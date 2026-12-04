import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  FindOptionsWhere,
  In,
  IsNull,
  QueryFailedError,
  Repository,
} from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { Roles } from '@common/constants';
import { AppLogger } from '@common/logger/app.logger';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  OFFLINE_SYNC_ACTION_UNIQUE_INDEX,
  OfflineSyncAction,
  OfflineSyncComplianceStatus,
  OfflineSyncResolution,
  OfflineSyncStatus,
} from './entities/offline-sync-action.entity';
import {
  OfflineSyncActionEvent,
  OfflineSyncEventType,
} from './entities/offline-sync-action-event.entity';
import type {
  ConfirmOfflineComplianceDto,
  ListOfflineActionsQueryDto,
  ResolveOfflineActionDto,
  SubmitOfflineActionDto,
} from './dto/offline-sync.dto';
import {
  decryptOfflineSyncPayload,
  encryptOfflineSyncPayload,
  offlineSyncPayloadHash,
} from './offline-sync-crypto.util';
import {
  computeNextRetryAt,
  initialCompliance,
  isTimeTrackingAction,
  OfflineSyncConflictError,
  OfflineSyncInvalidError,
  OfflineSyncNotReadyError,
} from './offline-sync-rules.util';
import { OfflineSyncApplier } from './offline-sync.applier';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  EmergencyPlan,
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import { FormSubmissionStatus } from '@modules/form-submission/entities/form-submission.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ShiftIncidentService } from '@modules/shift-incident/shift-incident.service';
import { OfflineBreakService } from '@modules/visit/offline-break.service';
import type { OfflineBreakAction } from '@modules/visit/offline-break.util';
import { SyncRejectionKind } from '@modules/visit/entities/sync-rejection.entity';
import {
  clientFacingReason,
  describeSyncFailure,
} from '@modules/visit/visit-bulk-sync.util';
import {
  OfflineSyncItemDto,
  OfflineSyncItemType,
} from './dto/offline-sync-batch.dto';
import {
  OFFLINE_BUNDLE_SCHEMA_VERSION,
  OFFLINE_BUNDLE_STALE_AFTER_SECONDS,
  OFFLINE_UNAVAILABLE_FEATURES,
  OfflineBundle,
  OfflineCarePlanItem,
  OfflineClient,
  OfflineEmergencyPlan,
} from './offline-sync.types';

/** Roles that review the organization's offline actions (conflicts, compliance). */
export const OFFLINE_SYNC_REVIEWER_ROLES: string[] = [
  Roles.ADMIN,
  Roles.SUPERADMIN,
  Roles.CARE_COORDINATOR,
];

/**
 * Per-action result of a batch submission.
 * - `synced`: applied (or already on the server); the device may clear it.
 * - `conflict`: server state differs; shown to the user, never overwritten.
 * - `failed`: not applied; stays visible as failed until retried or resolved.
 * - `rejected`: the action id was already used for a different action.
 */
export type OfflineSyncOutcome = 'synced' | 'conflict' | 'failed' | 'rejected';

export interface OfflineSyncActionView {
  id: string;
  actionId: string;
  actionType: string;
  userId: string;
  visitId: string | null;
  visitActionId: string | null;
  status: OfflineSyncStatus;
  clientRecordedAt: string;
  serverReceivedAt: string;
  syncedAt: string | null;
  retryCount: number;
  lastError: string | null;
  nextRetryAt: string | null;
  conflictReason: string | null;
  conflictDetails: Record<string, unknown> | null;
  resultEntityId: string | null;
  source: string;
  official: boolean;
  complianceStatus: OfflineSyncComplianceStatus;
  resolution: OfflineSyncResolution | null;
  resolvedAt: string | null;
}

export interface OfflineSyncSubmitResult {
  actionId: string;
  outcome: OfflineSyncOutcome;
  /** True when the action had been received before; it was not applied twice. */
  duplicate: boolean;
  reason?: string;
  action: OfflineSyncActionView | null;
}

const iso = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

const GENERIC_ERROR =
  'Server error while saving this action. It will be retried.';

const ATTEMPTABLE_STATUSES = [OfflineSyncStatus.PENDING, OfflineSyncStatus.FAILED];

/** TypeORM's update type does not accept `unknown`-valued JSON columns as-is. */
const asUpdate = (
  patch: Partial<OfflineSyncAction>,
): QueryDeepPartialEntity<OfflineSyncAction> =>
  patch as unknown as QueryDeepPartialEntity<OfflineSyncAction>;

function isUniqueActionViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string; constraint?: string };
    }
  ).driverError;
  return (
    driverError?.code === '23505' &&
    driverError?.constraint === OFFLINE_SYNC_ACTION_UNIQUE_INDEX
  );
}

/**
 * - `synced`: stored now; the device clears the item.
 * - `duplicate`: the server already had it; the device clears the item.
 * - `rejected`: business-rule rejection (4xx); resending the same item will not help.
 * - `failed`: unexpected server error; the device keeps the item and retries.
 */
export type OfflineSyncItemStatus =
  | 'synced'
  | 'duplicate'
  | 'rejected'
  | 'failed';

export type OfflineSyncItemResult = {
  index: number;
  type: OfflineSyncItemType;
  clientRequestId: string;
  visitId: string;
  syncStatus: OfflineSyncItemStatus;
  /** Server id of the stored break event or incident report. */
  id: string | null;
  capturedAt: string | null;
  httpStatus?: number | null;
  code?: string | null;
  reason?: string;
};

export type OfflineSyncBatchResult = {
  results: OfflineSyncItemResult[];
  summary: Record<OfflineSyncItemStatus, number>;
};

@Injectable()
export class OfflineSyncService {
  constructor(
    @InjectRepository(OfflineSyncAction)
    private readonly actionRepo: Repository<OfflineSyncAction>,
    @InjectRepository(OfflineSyncActionEvent)
    private readonly eventRepo: Repository<OfflineSyncActionEvent>,
    private readonly dataSource: DataSource,
    private readonly applier: OfflineSyncApplier,
    private readonly logger: AppLogger,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(EmergencyPlan)
    private readonly planRepo: Repository<EmergencyPlan>,
    private readonly offlineBreakService: OfflineBreakService,
    private readonly shiftIncidentService: ShiftIncidentService,
  ) {}

  /**
   * Stores each queued action (encrypted) and applies it. Actions are handled
   * one by one, oldest first, so one failure never blocks or drops the rest.
   */
  async submitActions(
    user: AuthTokenPayload,
    actions: SubmitOfflineActionDto[],
    now = new Date(),
  ) {
    const { orgId, userId } = this.requireUser(user);
    const ordered = actions
      .map((action, index) => ({ action, index }))
      .sort((a, b) => {
        const diff =
          new Date(a.action.clientRecordedAt).getTime() -
          new Date(b.action.clientRecordedAt).getTime();
        return diff || a.index - b.index;
      });

    const results: OfflineSyncSubmitResult[] = new Array(actions.length);
    for (const { action, index } of ordered) {
      results[index] = await this.submitOne(orgId, userId, user, action, now);
    }

    const count = (outcome: OfflineSyncOutcome) =>
      results.filter((r) => r.outcome === outcome).length;
    return successResponse(
      {
        results,
        summary: {
          synced: count('synced'),
          conflict: count('conflict'),
          failed: count('failed'),
          rejected: count('rejected'),
          duplicate: results.filter((r) => r.duplicate).length,
        },
      },
      'Offline actions processed',
    );
  }

  private async submitOne(
    orgId: string,
    userId: string,
    user: AuthTokenPayload,
    dto: SubmitOfflineActionDto,
    now: Date,
  ): Promise<OfflineSyncSubmitResult> {
    const payloadHash = this.hashAction(dto);

    let row = await this.actionRepo.findOne({
      where: { orgId, actionId: dto.actionId },
    });
    let duplicate = Boolean(row);

    if (!row) {
      try {
        row = await this.queueAction(orgId, userId, user, dto, payloadHash, now);
      } catch (error) {
        if (!isUniqueActionViolation(error)) {
          this.logger.error(
            'Failed to queue offline action',
            error instanceof Error ? error : { detail: String(error) },
          );
          return {
            actionId: dto.actionId,
            outcome: 'failed',
            duplicate: false,
            reason: GENERIC_ERROR,
            action: null,
          };
        }
        // Two uploads of the same action raced; the other one stored it.
        row = await this.actionRepo.findOne({
          where: { orgId, actionId: dto.actionId },
        });
        duplicate = true;
        if (!row) throw error;
      }
    }
    if (!row) throw new NotFoundException('Offline action not found');

    if (duplicate && (row.userId !== userId || row.payloadHash !== payloadHash)) {
      await this.recordEvent(row, OfflineSyncEventType.DUPLICATE_REJECTED, {
        actorUserId: userId,
        payloadHash,
        detail: 'Action id reused with different content',
      });
      return {
        actionId: dto.actionId,
        outcome: 'rejected',
        duplicate: true,
        reason:
          'This action id was already used for a different action. Generate a new id.',
        action: row.userId === userId ? this.toView(row) : null,
      };
    }

    if (duplicate) {
      if (!ATTEMPTABLE_STATUSES.includes(row.status)) {
        await this.recordEvent(row, OfflineSyncEventType.DUPLICATE, {
          actorUserId: userId,
          detail: `Already ${row.status}; not applied again`,
        });
        return this.resultFor(row, true);
      }
      await this.recordEvent(row, OfflineSyncEventType.RETRIED, {
        actorUserId: userId,
        detail: `Retry ${row.retryCount + 1}`,
      });
    }

    const updated = await this.attempt(row, user, now, false);
    return this.resultFor(updated, duplicate);
  }

  private async queueAction(
    orgId: string,
    userId: string,
    user: AuthTokenPayload,
    dto: SubmitOfflineActionDto,
    payloadHash: string,
    now: Date,
  ): Promise<OfflineSyncAction> {
    const encrypted = encryptOfflineSyncPayload(dto.payload, {
      orgId,
      actionId: dto.actionId,
    });
    const compliance = initialCompliance(dto.actionType);
    const row = await this.actionRepo.save(
      this.actionRepo.create({
        orgId,
        userId,
        userRole: user.role ?? null,
        actionId: dto.actionId,
        actionType: dto.actionType,
        visitId: dto.visitId ?? null,
        visitActionId: dto.visitActionId ?? null,
        status: OfflineSyncStatus.PENDING,
        keyVersion: encrypted.keyVersion,
        payloadIv: encrypted.iv,
        payloadTag: encrypted.tag,
        payloadCiphertext: encrypted.ciphertext,
        payloadHash,
        clientRecordedAt: new Date(dto.clientRecordedAt),
        serverReceivedAt: now,
        retryCount: 0,
        source: 'OFFLINE',
        official: compliance.official,
        complianceStatus: compliance.complianceStatus,
      }),
    );
    await this.recordEvent(row, OfflineSyncEventType.QUEUED, {
      actorUserId: userId,
    });
    return row;
  }

  /**
   * One apply attempt in its own transaction. The action row is locked, so a
   * concurrent retry of the same action cannot apply it a second time.
   */
  private async attempt(
    row: OfflineSyncAction,
    user: AuthTokenPayload,
    now: Date,
    force: boolean,
  ): Promise<OfflineSyncAction> {
    try {
      const outcome = await this.dataSource.transaction(async (manager) => {
        const locked = await manager.findOne(OfflineSyncAction, {
          where: { id: row.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw new NotFoundException('Offline action not found');
        const allowed = force
          ? [...ATTEMPTABLE_STATUSES, OfflineSyncStatus.CONFLICT]
          : ATTEMPTABLE_STATUSES;
        if (!allowed.includes(locked.status)) {
          // Already synced by a concurrent request: nothing to apply.
          return { row: locked, applied: false };
        }

        const result = await this.applier.apply(manager, {
          orgId: locked.orgId,
          userId: locked.userId,
          user: this.actingUser(locked, user),
          actionId: locked.actionId,
          actionType: locked.actionType,
          visitId: locked.visitId,
          visitActionId: locked.visitActionId,
          clientRecordedAt: new Date(locked.clientRecordedAt),
          serverReceivedAt: new Date(locked.serverReceivedAt),
          payload: this.decryptPayload(locked),
          force,
        });

        const patch: Partial<OfflineSyncAction> = {
          status: OfflineSyncStatus.SYNCED,
          syncedAt: now,
          visitId: result.visitId ?? locked.visitId,
          resultEntityId: result.resultEntityId,
          lastError: null,
          nextRetryAt: null,
        };
        await manager.update(OfflineSyncAction, locked.id, asUpdate(patch));
        const synced = { ...locked, ...patch } as OfflineSyncAction;
        await this.recordEvent(
          synced,
          OfflineSyncEventType.SYNCED,
          {
            actorUserId: user.id ?? null,
            detail: result.alreadyApplied
              ? 'Matched an identical server record; nothing written'
              : `Applied${force ? ' (conflict resolved with KEEP_CLIENT)' : ''}`,
          },
          manager,
        );
        return { row: synced, applied: true };
      });
      return outcome.row;
    } catch (error) {
      return this.recordFailure(row, user, error, now);
    }
  }

  private async recordFailure(
    row: OfflineSyncAction,
    user: AuthTokenPayload,
    error: unknown,
    now: Date,
  ): Promise<OfflineSyncAction> {
    const current =
      (await this.actionRepo.findOne({ where: { id: row.id } })) ?? row;
    if (current.status === OfflineSyncStatus.SYNCED) return current;
    const retryCount = current.retryCount + 1;

    let patch: Partial<OfflineSyncAction>;
    let event: OfflineSyncEventType;
    if (error instanceof OfflineSyncConflictError) {
      patch = {
        status: OfflineSyncStatus.CONFLICT,
        conflictReason: error.message,
        conflictDetails: error.details,
        lastError: error.message,
        nextRetryAt: null,
        retryCount,
      };
      event = OfflineSyncEventType.CONFLICTED;
    } else {
      const known =
        error instanceof OfflineSyncInvalidError ||
        error instanceof OfflineSyncNotReadyError;
      if (!known) {
        this.logger.error(
          'Offline action apply failed',
          error instanceof Error ? error : { detail: String(error) },
        );
      }
      const message = known
        ? (error as Error).message
        : this.clientMessage(error);
      patch = {
        status: OfflineSyncStatus.FAILED,
        lastError: message,
        // Invalid actions need a person; the rest retry with backoff.
        nextRetryAt:
          error instanceof OfflineSyncInvalidError
            ? null
            : computeNextRetryAt(retryCount, now),
        retryCount,
      };
      event = OfflineSyncEventType.FAILED;
    }

    const failed = { ...current, ...patch } as OfflineSyncAction;
    try {
      await this.actionRepo.update(current.id, asUpdate(patch));
    } catch (updateError) {
      this.logger.error(
        'Failed to record offline action failure',
        updateError instanceof Error
          ? updateError
          : { detail: String(updateError) },
      );
    }
    await this.recordEvent(failed, event, {
      actorUserId: user.id ?? null,
      detail: patch.lastError ?? null,
    });
    return failed;
  }

  async listActions(user: AuthTokenPayload, query: ListOfflineActionsQueryDto) {
    const { orgId, userId } = this.requireUser(user);
    const reviewer = this.isReviewer(user);
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;

    const where: FindOptionsWhere<OfflineSyncAction> = { orgId };
    if (!reviewer) where.userId = userId;
    else if (query.userId) where.userId = query.userId;
    if (query.status) where.status = query.status;
    if (query.complianceStatus) where.complianceStatus = query.complianceStatus;
    if (query.actionType) where.actionType = query.actionType;

    const [rows, total] = await this.actionRepo.findAndCount({
      where,
      order: { serverReceivedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return successResponse(
      {
        rows: rows.map((row) => this.toView(row)),
        total,
        page,
        limit,
        hasMore: (page - 1) * limit + rows.length < total,
      },
      'Offline actions fetched',
    );
  }

  /** Counts per status for the device's sync badge. */
  async getStatusSummary(user: AuthTokenPayload) {
    const { orgId, userId } = this.requireUser(user);
    const statuses = Object.values(OfflineSyncStatus);
    const counts = await Promise.all(
      statuses.map((status) =>
        this.actionRepo.count({ where: { orgId, userId, status } }),
      ),
    );
    const summary = Object.fromEntries(
      statuses.map((status, i) => [status, counts[i]]),
    ) as Record<OfflineSyncStatus, number>;
    return successResponse(
      {
        ...summary,
        needsAttention:
          summary[OfflineSyncStatus.FAILED] + summary[OfflineSyncStatus.CONFLICT],
      },
      'Offline sync status fetched',
    );
  }

  async getAction(user: AuthTokenPayload, id: string) {
    const row = await this.findVisible(user, id);
    const events = await this.eventRepo.find({
      where: { syncActionId: row.id },
      order: { createdAt: 'ASC' },
    });
    return successResponse(
      {
        ...this.toView(row),
        auditTrail: events.map((e) => ({
          id: e.id,
          event: e.event,
          statusAfter: e.statusAfter,
          actorUserId: e.actorUserId,
          payloadHash: e.payloadHash,
          detail: e.detail,
          createdAt: iso(e.createdAt),
        })),
      },
      'Offline action fetched',
    );
  }

  /** Manual retry of a FAILED action (the device also retries by re-submitting). */
  async retryAction(user: AuthTokenPayload, id: string, now = new Date()) {
    const row = await this.findVisible(user, id);
    if (!ATTEMPTABLE_STATUSES.includes(row.status)) {
      throw new BadRequestException(
        `Only pending or failed actions can be retried (this one is ${row.status}).`,
      );
    }
    await this.recordEvent(row, OfflineSyncEventType.RETRIED, {
      actorUserId: user.id ?? null,
      detail: `Manual retry ${row.retryCount + 1}`,
    });
    const updated = await this.attempt(row, user, now, false);
    return successResponse(this.resultFor(updated, false), 'Retry processed');
  }

  /** A reviewer decides a conflict (or a failed action) with an audited note. */
  async resolveAction(
    user: AuthTokenPayload,
    id: string,
    dto: ResolveOfflineActionDto,
    now = new Date(),
  ) {
    this.assertReviewer(user);
    const row = await this.findVisible(user, id);
    if (
      row.status !== OfflineSyncStatus.CONFLICT &&
      row.status !== OfflineSyncStatus.FAILED
    ) {
      throw new BadRequestException(
        `Only conflicted or failed actions can be resolved (this one is ${row.status}).`,
      );
    }

    const resolutionPatch: Partial<OfflineSyncAction> = {
      resolution: dto.resolution,
      resolvedBy: user.id ?? null,
      resolvedAt: now,
      resolutionNote: dto.note,
    };

    if (dto.resolution === OfflineSyncResolution.KEEP_SERVER) {
      const patch: Partial<OfflineSyncAction> = {
        ...resolutionPatch,
        status: OfflineSyncStatus.DISCARDED,
        nextRetryAt: null,
      };
      await this.actionRepo.update(row.id, asUpdate(patch));
      const discarded = { ...row, ...patch } as OfflineSyncAction;
      await this.recordEvent(discarded, OfflineSyncEventType.RESOLVED, {
        actorUserId: user.id ?? null,
        detail: `KEEP_SERVER: ${dto.note}`,
      });
      return successResponse(
        this.toView(discarded),
        'Conflict resolved; server record kept',
      );
    }

    const updated = await this.attempt(row, user, now, true);
    if (updated.status === OfflineSyncStatus.SYNCED) {
      await this.actionRepo.update(row.id, asUpdate(resolutionPatch));
      const resolved = { ...updated, ...resolutionPatch } as OfflineSyncAction;
      await this.recordEvent(resolved, OfflineSyncEventType.RESOLVED, {
        actorUserId: user.id ?? null,
        detail: `KEEP_CLIENT: ${dto.note}`,
      });
      return successResponse(
        this.toView(resolved),
        'Conflict resolved; offline action applied',
      );
    }
    return successResponse(
      this.toView(updated),
      'The offline action could not be applied; it is still unresolved',
    );
  }

  /**
   * EVV / payer compliance gate. Offline time records stay unofficial
   * (official=false) until a reviewer other than the DSP confirms them.
   */
  async confirmCompliance(
    user: AuthTokenPayload,
    id: string,
    dto: ConfirmOfflineComplianceDto,
    now = new Date(),
  ) {
    this.assertReviewer(user);
    const row = await this.findVisible(user, id);
    if (!isTimeTrackingAction(row.actionType)) {
      throw new BadRequestException(
        'Only clock and break actions need EVV / payer confirmation.',
      );
    }
    if (row.status !== OfflineSyncStatus.SYNCED) {
      throw new BadRequestException(
        'Only synchronized actions can be confirmed for compliance.',
      );
    }
    if (row.complianceStatus !== OfflineSyncComplianceStatus.PENDING_REVIEW) {
      throw new BadRequestException(
        `Compliance was already reviewed (${row.complianceStatus}).`,
      );
    }
    if (row.userId === user.id) {
      throw new ForbiddenException(
        'You cannot confirm compliance for your own time records.',
      );
    }

    const confirmed = dto.decision === OfflineSyncComplianceStatus.CONFIRMED;
    const patch: Partial<OfflineSyncAction> = {
      complianceStatus: dto.decision,
      official: confirmed,
      complianceReviewedBy: user.id ?? null,
      complianceReviewedAt: now,
      complianceNote: dto.note ?? null,
    };
    await this.actionRepo.update(row.id, asUpdate(patch));
    const reviewed = { ...row, ...patch } as OfflineSyncAction;
    await this.recordEvent(
      reviewed,
      confirmed
        ? OfflineSyncEventType.COMPLIANCE_CONFIRMED
        : OfflineSyncEventType.COMPLIANCE_REJECTED,
      { actorUserId: user.id ?? null, detail: dto.note ?? null },
    );
    return successResponse(
      this.toView(reviewed),
      confirmed
        ? 'Offline time record confirmed as official'
        : 'Offline time record rejected for compliance',
    );
  }

  private async findVisible(
    user: AuthTokenPayload,
    id: string,
  ): Promise<OfflineSyncAction> {
    const { orgId, userId } = this.requireUser(user);
    const row = await this.actionRepo.findOne({ where: { id, orgId } });
    if (!row || (!this.isReviewer(user) && row.userId !== userId)) {
      throw new NotFoundException('Offline action not found');
    }
    return row;
  }

  /** The original submitter acts for the record; a reviewer's id is only audited. */
  private actingUser(
    row: OfflineSyncAction,
    actor: AuthTokenPayload,
  ): AuthTokenPayload {
    if (actor.id === row.userId) return actor;
    return {
      id: row.userId,
      org_id: row.orgId,
      role: row.userRole ?? undefined,
    };
  }

  private decryptPayload(row: OfflineSyncAction): unknown {
    try {
      return decryptOfflineSyncPayload(
        {
          keyVersion: row.keyVersion,
          iv: row.payloadIv,
          tag: row.payloadTag,
          ciphertext: row.payloadCiphertext,
        },
        { orgId: row.orgId, actionId: row.actionId },
      );
    } catch {
      throw new OfflineSyncInvalidError(
        'Stored payload could not be decrypted',
      );
    }
  }

  private hashAction(dto: SubmitOfflineActionDto): string {
    return offlineSyncPayloadHash({
      actionType: dto.actionType,
      clientRecordedAt: new Date(dto.clientRecordedAt).toISOString(),
      visitId: dto.visitId ?? null,
      visitActionId: dto.visitActionId ?? null,
      payload: dto.payload ?? null,
    });
  }

  private async recordEvent(
    row: OfflineSyncAction,
    event: OfflineSyncEventType,
    extra: {
      actorUserId?: string | null;
      payloadHash?: string;
      detail?: string | null;
    },
    manager?: EntityManager,
  ): Promise<void> {
    const entry: Partial<OfflineSyncActionEvent> = {
      orgId: row.orgId,
      syncActionId: row.id,
      actionId: row.actionId,
      event,
      statusAfter: row.status,
      actorUserId: extra.actorUserId ?? null,
      payloadHash: extra.payloadHash ?? row.payloadHash,
      detail: extra.detail ?? null,
    };
    if (manager) {
      // Inside the apply transaction: the audit row commits with the change.
      await manager.save(
        OfflineSyncActionEvent,
        manager.create(OfflineSyncActionEvent, entry),
      );
      return;
    }
    try {
      await this.eventRepo.save(this.eventRepo.create(entry));
    } catch (error) {
      this.logger.error(
        'Failed to write offline sync audit event',
        error instanceof Error ? error : { detail: String(error) },
      );
    }
  }

  private resultFor(
    row: OfflineSyncAction,
    duplicate: boolean,
  ): OfflineSyncSubmitResult {
    const outcome: OfflineSyncOutcome =
      row.status === OfflineSyncStatus.SYNCED ||
      row.status === OfflineSyncStatus.DISCARDED
        ? 'synced'
        : row.status === OfflineSyncStatus.CONFLICT
          ? 'conflict'
          : 'failed';
    return {
      actionId: row.actionId,
      outcome,
      duplicate,
      reason:
        row.status === OfflineSyncStatus.CONFLICT
          ? (row.conflictReason ?? undefined)
          : row.status === OfflineSyncStatus.FAILED ||
              row.status === OfflineSyncStatus.PENDING
            ? (row.lastError ?? undefined)
            : undefined,
      action: this.toView(row),
    };
  }

  toView(row: OfflineSyncAction): OfflineSyncActionView {
    return {
      id: row.id,
      actionId: row.actionId,
      actionType: row.actionType,
      userId: row.userId,
      visitId: row.visitId ?? null,
      visitActionId: row.visitActionId ?? null,
      status: row.status,
      clientRecordedAt: iso(row.clientRecordedAt) as string,
      serverReceivedAt: iso(row.serverReceivedAt) as string,
      syncedAt: iso(row.syncedAt),
      retryCount: row.retryCount ?? 0,
      lastError: row.lastError ?? null,
      nextRetryAt: iso(row.nextRetryAt),
      conflictReason: row.conflictReason ?? null,
      conflictDetails: row.conflictDetails ?? null,
      resultEntityId: row.resultEntityId ?? null,
      source: row.source,
      official: Boolean(row.official),
      complianceStatus: row.complianceStatus,
      resolution: row.resolution ?? null,
      resolvedAt: iso(row.resolvedAt),
    };
  }

  private clientMessage(error: unknown): string {
    if (error instanceof BadRequestException) return error.message;
    if (error instanceof ForbiddenException) return error.message;
    if (error instanceof NotFoundException) return error.message;
    return GENERIC_ERROR;
  }

  private isReviewer(user: AuthTokenPayload): boolean {
    return OFFLINE_SYNC_REVIEWER_ROLES.includes(user.role ?? '');
  }

  private assertReviewer(user: AuthTokenPayload): void {
    if (!this.isReviewer(user)) {
      throw new ForbiddenException(
        'Only administrators and care coordinators can do this.',
      );
    }
  }

  private requireUser(user: AuthTokenPayload): {
    orgId: string;
    userId: string;
  } {
    if (!user?.id || !user.org_id) {
      throw new UnauthorizedException('Invalid session');
    }
    return { orgId: user.org_id, userId: user.id };
  }

  /**
   * Flushes a device's offline queue. Items are applied one at a time in the
   * order they were captured (so a break start lands before its end even if
   * the device sent them out of order), and one rejected item does not block
   * the rest. Results come back in request order.
   */
  async syncBatch(
    items: OfflineSyncItemDto[],
    user: AuthTokenPayload,
  ): Promise<OfflineSyncBatchResult> {
    const results: OfflineSyncItemResult[] = new Array(items.length);

    for (const index of this.processingOrder(items)) {
      results[index] = await this.syncItem(items[index], index, user);
    }

    const summary: Record<OfflineSyncItemStatus, number> = {
      synced: 0,
      duplicate: 0,
      rejected: 0,
      failed: 0,
    };
    for (const result of results) summary[result.syncStatus] += 1;
    return { results, summary };
  }

  /** Indexes sorted by capture time; items without one keep their position. */
  processingOrder(items: OfflineSyncItemDto[]): number[] {
    const captured = items.map((item) => {
      const raw = item.clientCapturedAt ?? item.occurredAt;
      const ms = raw ? new Date(raw).getTime() : Number.NaN;
      return Number.isNaN(ms) ? null : ms;
    });
    return items
      .map((_, index) => index)
      .sort((a, b) => {
        const ta = captured[a];
        const tb = captured[b];
        if (ta == null || tb == null || ta === tb) return a - b;
        return ta - tb;
      });
  }

  private async syncItem(
    item: OfflineSyncItemDto,
    index: number,
    user: AuthTokenPayload,
  ): Promise<OfflineSyncItemResult> {
    const base = {
      index,
      type: item.type,
      clientRequestId: item.clientRequestId,
      visitId: item.visitId,
    };
    try {
      if (item.type === 'INCIDENT_REPORT') {
        const { incident, deduplicated } =
          await this.shiftIncidentService.createWithReceipt(
            {
              visitId: item.visitId,
              clientRequestId: item.clientRequestId,
              clientCapturedAt: item.clientCapturedAt,
              occurredAt: item.occurredAt,
              defaultOccurredAt: item.defaultOccurredAt,
              location: item.location,
              originalLocation: item.originalLocation,
              details: item.details ?? '',
            },
            user,
          );
        return {
          ...base,
          syncStatus: deduplicated ? 'duplicate' : 'synced',
          id: incident.id,
          capturedAt: new Date(incident.occurredAt).toISOString(),
        };
      }

      const receipt = await this.offlineBreakService.recordBreakEvent(
        item.visitId,
        {
          action: item.type as OfflineBreakAction,
          clientRequestId: item.clientRequestId,
          clientCapturedAt: item.clientCapturedAt,
          latitude: item.latitude,
          longitude: item.longitude,
        },
        user,
      );
      return {
        ...base,
        syncStatus: receipt.deduplicated ? 'duplicate' : 'synced',
        id: receipt.id,
        capturedAt: receipt.capturedAt,
      };
    } catch (error) {
      const failure = describeSyncFailure(error);
      const rejected = failure.kind === SyncRejectionKind.REJECTED;
      const logLine = JSON.stringify({
        event: rejected ? 'offline_item_rejected' : 'offline_item_failed',
        type: item.type,
        clientRequestId: item.clientRequestId,
        visitId: item.visitId,
        userId: user.id ?? null,
        httpStatus: failure.httpStatus,
        reason: failure.reason,
      });
      if (rejected) {
        this.logger.warn(logLine);
      } else {
        this.logger.error(
          logLine,
          error instanceof Error ? error : { detail: String(error) },
        );
      }
      return {
        ...base,
        syncStatus: rejected ? 'rejected' : 'failed',
        id: null,
        capturedAt: null,
        httpStatus: failure.httpStatus,
        code: failure.code,
        reason: clientFacingReason(failure),
      };
    }
  }

  /**
   * Essential, read-only data for offline use by the signed-in DSP.
   * Scope comes only from the JWT (user id + org id); no client ids are accepted.
   */
  async getBundle(user: AuthTokenPayload, now: Date = new Date()) {
    const dspId = user?.id;
    const orgId = user?.org_id;
    if (!dspId || !orgId) {
      throw new ForbiddenException('Access Denied');
    }

    const bundle = await this.buildBundle(dspId, orgId, now);
    return successResponse(bundle, 'Offline bundle fetched');
  }

  async buildBundle(
    dspId: string,
    orgId: string,
    now: Date = new Date(),
  ): Promise<OfflineBundle> {
    const assignments = await this.caregiverPatientRepo.find({
      where: { userId: dspId, deletedAt: IsNull() },
      select: ['clientId'],
    });
    const assignedIds = Array.from(
      new Set(assignments.map((row) => row.clientId).filter(Boolean)),
    );

    let clients: OfflineClient[] = [];
    if (assignedIds.length > 0) {
      const patients = await this.patientRepo.find({
        where: { id: In(assignedIds), orgId, deletedAt: IsNull() },
        order: { lastName: 'ASC', firstName: 'ASC' },
      });
      // Defensive: never return a patient that was not part of the assignment set.
      const assignedSet = new Set(assignedIds);
      const scoped = patients.filter(
        (patient) => assignedSet.has(patient.id) && patient.orgId === orgId,
      );

      const plans = scoped.length ? await this.loadEmergencyPlans(orgId) : [];
      clients = scoped.map((patient) => this.toOfflineClient(patient, plans));
    }

    return {
      schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
      syncedAt: now.toISOString(),
      staleAfterSeconds: OFFLINE_BUNDLE_STALE_AFTER_SECONDS,
      dspId,
      clients,
      offlineUnavailable: OFFLINE_UNAVAILABLE_FEATURES.map((f) => ({ ...f })),
    };
  }

  private async loadEmergencyPlans(orgId: string): Promise<EmergencyPlan[]> {
    return this.planRepo
      .createQueryBuilder('plan')
      .leftJoinAndSelect('plan.formSubmission', 'formSubmission')
      .leftJoinAndSelect('formSubmission.templateVersion', 'templateVersion')
      .leftJoinAndSelect('plan.file', 'file')
      .where('plan.org_id = :orgId', { orgId })
      .andWhere('plan.deleted_at IS NULL')
      .orderBy('plan.created_at', 'DESC')
      .getMany();
  }

  private toOfflineClient(
    patient: Patient,
    plans: EmergencyPlan[],
  ): OfflineClient {
    const applicable = plans.filter(
      (plan) =>
        plan.scope === EmergencyPlanScope.GLOBAL ||
        (plan.clientIds ?? []).includes(patient.id),
    );

    return {
      id: patient.id,
      firstName: patient.firstName,
      lastName: patient.lastName,
      address: patient.address,
      buildingNumber: patient.buildingNumber,
      apartmentNumber: patient.apartmentNumber,
      county: patient.county,
      phone: patient.phone,
      primaryContactName: patient.primaryContactName,
      primaryContactPhone: patient.primaryContactPhone,
      notes: patient.notes,
      carePlan: (patient.carePlanLabels ?? [])
        .filter((item) => item && item.id && item.label)
        .map(
          (item): OfflineCarePlanItem => ({
            id: item.id,
            label: item.label,
            category: item.category ?? null,
            actionable: item.actionable !== false,
          }),
        ),
      emergencyPlans: applicable
        .map((plan) => this.toOfflinePlan(plan))
        .filter((plan): plan is OfflineEmergencyPlan => plan !== null),
      updatedAt: patient.updatedAt,
    };
  }

  /** Only approved content: submitted (non-draft) form plans, or a document plan with a file. */
  private toOfflinePlan(plan: EmergencyPlan): OfflineEmergencyPlan | null {
    if (plan.sourceType === EmergencyPlanSourceType.FORM) {
      const submission = plan.formSubmission;
      if (
        !submission ||
        submission.deletedAt ||
        submission.status === FormSubmissionStatus.DRAFT
      ) {
        return null;
      }
      return {
        id: plan.id,
        name: plan.name,
        scope: plan.scope,
        sourceType: plan.sourceType,
        instructions: {
          data: submission.data,
          schema: submission.templateVersion?.schema ?? null,
          templateVersion: submission.templateVersion?.version ?? null,
        },
        document: null,
        updatedAt: plan.updatedAt,
      };
    }

    if (!plan.file || plan.file.deletedAt) {
      return null;
    }
    return {
      id: plan.id,
      name: plan.name,
      scope: plan.scope,
      sourceType: plan.sourceType,
      instructions: null,
      document: {
        fileId: plan.file.id,
        originalFilename: plan.file.originalFilename,
        mimeType: plan.file.mimeType ?? null,
        availableOffline: false,
      },
      updatedAt: plan.updatedAt,
    };
  }
}
