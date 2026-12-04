import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, EntityManager, IsNull } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ShiftIncident } from '@modules/shift-incident/entities/shift-incident.entity';
import { ShiftIncidentService } from '@modules/shift-incident/shift-incident.service';
import { assertDspClockInAllowed } from '@modules/visit/dsp-clock-in-gate';
import { VisitBreakInterval } from '@modules/visit/entities/visit-break-interval.entity';
import {
  DocumentationStatus,
  Visit,
} from '@modules/visit/entities/visit.entity';
import { OfflineSyncActionType } from './entities/offline-sync-action.entity';
import {
  assertNotFromFuture,
  getOfflineSyncMaxDriftMs,
  OfflineSyncConflictError,
  OfflineSyncInvalidError,
  OfflineSyncNotReadyError,
  parseBreakPayload,
  parseClockInPayload,
  parseClockOutPayload,
  parseIncidentPayload,
  reconcileBreak,
  withinDrift,
} from './offline-sync-rules.util';

export interface OfflineApplyContext {
  orgId: string;
  userId: string;
  user: AuthTokenPayload;
  actionId: string;
  actionType: OfflineSyncActionType;
  visitId: string | null;
  visitActionId: string | null;
  clientRecordedAt: Date;
  serverReceivedAt: Date;
  payload: unknown;
  /** Set only when a reviewer resolved a conflict with KEEP_CLIENT. */
  force: boolean;
}

export interface OfflineApplyResult {
  visitId: string | null;
  resultEntityId: string | null;
  /** The server already held this exact record; nothing was written. */
  alreadyApplied: boolean;
}

/** Visits in these states are closed; offline actions never change them. */
const CLOSED_VISIT_STATUSES: string[] = [
  SHIFT_STATUS.APPROVED,
  SHIFT_STATUS.CANCELLED,
];

const iso = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

/**
 * Applies one decrypted offline action to the server records. Every check that
 * finds the server state different from what the device saw raises
 * OfflineSyncConflictError instead of overwriting it.
 */
@Injectable()
export class OfflineSyncApplier {
  constructor(private readonly shiftIncidentService: ShiftIncidentService) {}

  async apply(
    manager: EntityManager,
    ctx: OfflineApplyContext,
  ): Promise<OfflineApplyResult> {
    switch (ctx.actionType) {
      case OfflineSyncActionType.CLOCK_IN:
        return this.applyClockIn(manager, ctx);
      case OfflineSyncActionType.CLOCK_OUT:
        return this.applyClockOut(manager, ctx);
      case OfflineSyncActionType.BREAK:
        return this.applyBreak(manager, ctx);
      case OfflineSyncActionType.INCIDENT:
        return this.applyIncident(manager, ctx);
      default:
        throw new OfflineSyncInvalidError('Unsupported action type');
    }
  }

  private async applyClockIn(
    manager: EntityManager,
    ctx: OfflineApplyContext,
  ): Promise<OfflineApplyResult> {
    const drift = getOfflineSyncMaxDriftMs();
    const payload = parseClockInPayload(ctx.payload);
    if (!ctx.force) {
      assertNotFromFuture(payload.occurredAt, ctx.serverReceivedAt, drift);
    }

    // The action id doubles as the visit's device id, so a clock-in that was
    // already applied is found again instead of creating a second visit.
    const prior = await manager.findOne(Visit, {
      where: { dspId: ctx.userId, clientVisitId: ctx.actionId },
      withDeleted: true,
    });
    if (prior) {
      if (prior.deletedAt) {
        throw new OfflineSyncConflictError(
          'The visit created by this clock-in was deleted on the server',
          { field: 'visit', visitId: prior.id },
        );
      }
      return this.reconcileClockInOnVisit(manager, ctx, prior, payload, drift);
    }

    if (ctx.visitId) {
      const visit = await this.resolveVisit(manager, ctx, true);
      if (visit.clientId !== payload.clientId) {
        throw new OfflineSyncInvalidError('clientId does not match the visit');
      }
      if (visit.startedAt) {
        return this.reconcileClockInOnVisit(
          manager,
          ctx,
          visit,
          payload,
          drift,
        );
      }
      this.assertVisitOpen(visit);
      await this.assertClockInAllowed(manager, ctx, payload, visit.id);
      await manager.update(Visit, visit.id, {
        startedAt: payload.occurredAt,
        activatedAt: ctx.serverReceivedAt,
        status: SHIFT_STATUS.RUNNING,
        updatedBy: ctx.userId,
      });
      return { visitId: visit.id, resultEntityId: visit.id, alreadyApplied: false };
    }

    const client = await manager.findOne(Patient, {
      where: { id: payload.clientId, orgId: ctx.orgId },
    });
    if (!client) throw new OfflineSyncInvalidError('Client not found');
    if (ctx.user.role === (Roles.DSP as string)) {
      const assignment = await manager.findOne(CaregiverPatient, {
        where: {
          userId: ctx.userId,
          clientId: payload.clientId,
          deletedAt: IsNull(),
        },
      });
      if (!assignment) {
        throw new OfflineSyncInvalidError('You are not assigned to this client');
      }
    }
    await this.assertClockInAllowed(manager, ctx, payload);

    const saved = await manager.save(
      Visit,
      manager.create(Visit, {
        orgId: ctx.orgId,
        dspId: ctx.userId,
        clientId: payload.clientId,
        clientVisitId: ctx.actionId,
        startedAt: payload.occurredAt,
        activatedAt: ctx.serverReceivedAt,
        status: SHIFT_STATUS.RUNNING,
        draft: false,
        latitude: payload.latitude,
        longitude: payload.longitude,
        address: payload.address,
        serviceType: payload.serviceType,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      }),
    );
    return { visitId: saved.id, resultEntityId: saved.id, alreadyApplied: false };
  }

  private async reconcileClockInOnVisit(
    manager: EntityManager,
    ctx: OfflineApplyContext,
    visit: Visit,
    payload: { clientId: string; occurredAt: Date },
    drift: number,
  ): Promise<OfflineApplyResult> {
    if (visit.clientId !== payload.clientId) {
      throw new OfflineSyncConflictError(
        'The server visit for this clock-in is for a different client',
        { field: 'clientId', visitId: visit.id },
      );
    }
    if (withinDrift(visit.startedAt, payload.occurredAt, drift)) {
      return { visitId: visit.id, resultEntityId: visit.id, alreadyApplied: true };
    }
    if (!ctx.force) {
      throw new OfflineSyncConflictError(
        'Server already has a different clock-in time for this visit',
        {
          field: 'startedAt',
          visitId: visit.id,
          serverValue: iso(visit.startedAt),
          clientValue: payload.occurredAt.toISOString(),
          maxDriftMinutes: drift / 60000,
        },
      );
    }
    this.assertVisitOpen(visit);
    if (visit.endedAt && payload.occurredAt >= new Date(visit.endedAt)) {
      throw new OfflineSyncInvalidError('Clock-in must be before clock-out');
    }
    await manager.update(Visit, visit.id, {
      startedAt: payload.occurredAt,
      updatedBy: ctx.userId,
    });
    return { visitId: visit.id, resultEntityId: visit.id, alreadyApplied: false };
  }

  private async assertClockInAllowed(
    manager: EntityManager,
    ctx: OfflineApplyContext,
    payload: { clientId: string; occurredAt: Date },
    excludeVisitId?: string,
  ): Promise<void> {
    try {
      await assertDspClockInAllowed(
        manager,
        ctx.userId,
        payload.clientId,
        excludeVisitId,
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw new OfflineSyncConflictError(error.message, {
          field: 'openShift',
        });
      }
      if (error instanceof NotFoundException) {
        throw new OfflineSyncInvalidError(error.message);
      }
      throw error;
    }

    const query = manager
      .createQueryBuilder(Visit, 'visit')
      .where('visit.dspId = :dspId', { dspId: ctx.userId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.startedAt <= :at', { at: payload.occurredAt })
      .andWhere('visit.endedAt > :at', { at: payload.occurredAt });
    if (excludeVisitId) {
      query.andWhere('visit.id != :excludeVisitId', { excludeVisitId });
    }
    const overlapping = await query.getOne();
    if (overlapping) {
      throw new OfflineSyncConflictError(
        'The offline clock-in falls inside another shift already recorded on the server',
        {
          field: 'startedAt',
          visitId: overlapping.id,
          serverValue: {
            startedAt: iso(overlapping.startedAt),
            endedAt: iso(overlapping.endedAt),
          },
          clientValue: payload.occurredAt.toISOString(),
        },
      );
    }
  }

  private async applyClockOut(
    manager: EntityManager,
    ctx: OfflineApplyContext,
  ): Promise<OfflineApplyResult> {
    const drift = getOfflineSyncMaxDriftMs();
    const payload = parseClockOutPayload(ctx.payload);
    if (!ctx.force) {
      assertNotFromFuture(payload.occurredAt, ctx.serverReceivedAt, drift);
    }
    const visit = await this.resolveVisit(manager, ctx, true);

    if (visit.endedAt) {
      if (withinDrift(visit.endedAt, payload.occurredAt, drift)) {
        return {
          visitId: visit.id,
          resultEntityId: visit.id,
          alreadyApplied: true,
        };
      }
      if (!ctx.force) {
        throw new OfflineSyncConflictError(
          'Server already has a different clock-out time for this visit',
          {
            field: 'endedAt',
            visitId: visit.id,
            serverValue: iso(visit.endedAt),
            clientValue: payload.occurredAt.toISOString(),
            maxDriftMinutes: drift / 60000,
          },
        );
      }
      this.assertVisitOpen(visit);
      this.assertAfterClockIn(visit, payload.occurredAt);
      await manager.update(Visit, visit.id, {
        endedAt: payload.occurredAt,
        updatedBy: ctx.userId,
      });
      return { visitId: visit.id, resultEntityId: visit.id, alreadyApplied: false };
    }

    this.assertVisitOpen(visit);
    if (visit.status !== SHIFT_STATUS.RUNNING) {
      throw new OfflineSyncConflictError(
        `The visit is ${visit.status ?? 'not running'} on the server, so it cannot be clocked out`,
        { field: 'status', visitId: visit.id, serverValue: visit.status },
      );
    }
    this.assertAfterClockIn(visit, payload.occurredAt);
    // Time is recorded; notes/checklist are finished online, so the shift is
    // flagged as documentation-incomplete rather than silently complete.
    await manager.update(Visit, visit.id, {
      endedAt: payload.occurredAt,
      status: SHIFT_STATUS.COMPLETED,
      documentationStatus: DocumentationStatus.INCOMPLETE,
      documentationIncompleteAt: ctx.serverReceivedAt,
      updatedBy: ctx.userId,
    });
    return { visitId: visit.id, resultEntityId: visit.id, alreadyApplied: false };
  }

  private async applyBreak(
    manager: EntityManager,
    ctx: OfflineApplyContext,
  ): Promise<OfflineApplyResult> {
    const drift = getOfflineSyncMaxDriftMs();
    const payload = parseBreakPayload(ctx.payload);
    if (!ctx.force) {
      assertNotFromFuture(payload.endedAt, ctx.serverReceivedAt, drift, 'endedAt');
    }
    const visit = await this.resolveVisit(manager, ctx, true);
    this.assertVisitOpen(visit);

    const existing = await manager.find(VisitBreakInterval, {
      where: { visitId: visit.id },
    });
    try {
      const match = reconcileBreak(existing, payload, drift);
      if (match) {
        return {
          visitId: visit.id,
          resultEntityId: match.id ?? null,
          alreadyApplied: true,
        };
      }
    } catch (error) {
      if (!(ctx.force && error instanceof OfflineSyncConflictError)) {
        throw error;
      }
      // Reviewer chose the offline break: it replaces the overlapping ones.
      const start = payload.startedAt.getTime();
      const end = payload.endedAt.getTime();
      const replaced = existing
        .filter(
          (row) =>
            new Date(row.startedAt).getTime() < end &&
            new Date(row.endedAt).getTime() > start,
        )
        .map((row) => row.id);
      if (replaced.length) await manager.delete(VisitBreakInterval, replaced);
    }

    if (
      visit.startedAt &&
      payload.startedAt.getTime() < new Date(visit.startedAt).getTime() - drift
    ) {
      throw new OfflineSyncInvalidError('Break starts before the clock-in');
    }
    if (
      visit.endedAt &&
      payload.endedAt.getTime() > new Date(visit.endedAt).getTime() + drift
    ) {
      throw new OfflineSyncInvalidError('Break ends after the clock-out');
    }

    const saved = await manager.save(
      VisitBreakInterval,
      manager.create(VisitBreakInterval, {
        visitId: visit.id,
        type: payload.type,
        startedAt: payload.startedAt,
        endedAt: payload.endedAt,
        startLatitude: payload.startLatitude ?? null,
        startLongitude: payload.startLongitude ?? null,
        endLatitude: payload.endLatitude ?? null,
        endLongitude: payload.endLongitude ?? null,
      }),
    );
    return { visitId: visit.id, resultEntityId: saved.id, alreadyApplied: false };
  }

  private async applyIncident(
    manager: EntityManager,
    ctx: OfflineApplyContext,
  ): Promise<OfflineApplyResult> {
    const payload = parseIncidentPayload(ctx.payload);
    const visit = await this.resolveVisit(manager, ctx, false, false);
    const occurredAt = payload.occurredAt ?? ctx.clientRecordedAt;

    // Reconciliation: the same report from this user is never filed twice.
    const existing = await manager.findOne(ShiftIncident, {
      where: {
        visitId: visit.id,
        createdBy: ctx.userId,
        details: payload.details,
        occurredAt: Between(
          new Date(occurredAt.getTime() - 1000),
          new Date(occurredAt.getTime() + 1000),
        ),
      },
    });
    if (existing) {
      return {
        visitId: visit.id,
        resultEntityId: existing.id,
        alreadyApplied: true,
      };
    }

    const incident = await this.shiftIncidentService.create(
      {
        visitId: visit.id,
        occurredAt: occurredAt.toISOString(),
        defaultOccurredAt: payload.defaultOccurredAt?.toISOString(),
        location: payload.location,
        originalLocation: payload.originalLocation,
        details: payload.details,
      },
      ctx.user,
    );
    return {
      visitId: visit.id,
      resultEntityId: incident.id,
      alreadyApplied: false,
    };
  }

  /** The visit an action targets: by server id, or by the offline clock-in's action id. */
  private async resolveVisit(
    manager: EntityManager,
    ctx: OfflineApplyContext,
    requireOwner: boolean,
    lock = true,
  ): Promise<Visit> {
    let visit: Visit | null = null;
    if (ctx.visitId) {
      visit = await manager.findOne(Visit, {
        where: { id: ctx.visitId, orgId: ctx.orgId },
      });
      if (!visit) throw new OfflineSyncInvalidError('Visit not found');
    } else if (ctx.visitActionId) {
      visit = await manager.findOne(Visit, {
        where: {
          orgId: ctx.orgId,
          dspId: ctx.userId,
          clientVisitId: ctx.visitActionId,
        },
      });
      if (!visit) {
        throw new OfflineSyncNotReadyError(
          'The clock-in for this visit has not synced yet',
        );
      }
    } else {
      throw new OfflineSyncInvalidError('visitId or visitActionId is required');
    }

    if (requireOwner && visit.dspId !== ctx.userId) {
      throw new OfflineSyncInvalidError('Not your shift');
    }

    // Incidents are written by ShiftIncidentService on its own connection; its
    // foreign-key check on the visit would wait forever on our row lock.
    if (!lock) return visit;

    // Lock the row so a concurrent online edit cannot interleave with this one.
    const locked = await manager.findOne(Visit, {
      where: { id: visit.id },
      lock: { mode: 'pessimistic_write' },
    });
    return locked ?? visit;
  }

  private assertVisitOpen(visit: Visit): void {
    if (CLOSED_VISIT_STATUSES.includes(visit.status)) {
      throw new OfflineSyncConflictError(
        `The visit is ${visit.status} on the server and can no longer be changed`,
        { field: 'status', visitId: visit.id, serverValue: visit.status },
      );
    }
  }

  private assertAfterClockIn(visit: Visit, occurredAt: Date): void {
    if (!visit.startedAt || occurredAt <= new Date(visit.startedAt)) {
      throw new OfflineSyncInvalidError('Clock-out must be after clock-in');
    }
  }
}
