import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { CareSession, CareSessionStatus } from './entities/care-session.entity';
import {
  CareStaffingInterval,
  StaffingProvider,
  StaffingRatio,
} from './entities/care-staffing-interval.entity';
import {
  TwoToOneConfirmation,
  ConfirmationRole,
  ConfirmationResponse,
} from './entities/two-to-one-confirmation.entity';
import { Visit } from './entities/visit.entity';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { ActionItemService } from '@modules/action-item/action-item.service';
import {
  AlertType,
  ActionItemPriority,
} from '@modules/action-item/entities/action-item.entity';
import { Patient } from '@modules/patient/entities/patient.entity';

const CONFIRMATION_DEADLINE_MINUTES = 5;

/**
 * MED-BUG-09: the moment a leaving DSP's staffing interval ends. Uses the
 * visit's clock-out time when it is a valid date in the past; falls back to
 * now (a delete, an auto-cancel, or a clock-out time from a skewed clock that
 * lies in the future).
 */
export function resolveIntervalBoundary(
  endedAt: Date | string | null | undefined,
  now: Date,
): Date {
  if (!endedAt) return now;
  const ended = new Date(endedAt);
  if (Number.isNaN(ended.getTime())) return now;
  return ended.getTime() < now.getTime() ? ended : now;
}

@Injectable()
export class CareSessionService {
  private readonly logger = new Logger(CareSessionService.name);

  constructor(
    @InjectRepository(CareSession)
    private readonly sessionRepo: Repository<CareSession>,
    @InjectRepository(CareStaffingInterval)
    private readonly intervalRepo: Repository<CareStaffingInterval>,
    @InjectRepository(TwoToOneConfirmation)
    private readonly confirmationRepo: Repository<TwoToOneConfirmation>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    private readonly dataSource: DataSource,
    private readonly notificationService: NotificationService,
    private readonly actionItemService: ActionItemService,
  ) {}

  /**
   * Called when a DSP's visit transitions to RUNNING.
   * Opens or joins a care session and manages the staffing interval.
   */
  async onVisitBecameRunning(
    manager: EntityManager,
    visit: Visit,
    orgId: string,
  ): Promise<void> {
    // Serialize the interval change with other clock-ins/outs for this client.
    await manager.findOne(Patient, {
      where: { id: visit.clientId },
      lock: { mode: 'pessimistic_write' },
    });
    const openSession = await manager.findOne(CareSession, {
      where: {
        orgId,
        clientId: visit.clientId,
        status: CareSessionStatus.OPEN,
      },
    });

    const now = new Date();

    if (!openSession) {
      await this.openNewSession(manager, visit, orgId, now);
      return;
    }

    const activeVisitsInSession = await manager
      .createQueryBuilder(Visit, 'v')
      .where('v.careSessionId = :sessionId', { sessionId: openSession.id })
      .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('v.endedAt IS NULL')
      .andWhere('v.deletedAt IS NULL')
      .andWhere('v.id != :visitId', { visitId: visit.id })
      .getMany();

    // Stale OPEN session with nobody running — close it and start fresh.
    if (activeVisitsInSession.length === 0) {
      await this.closeCurrentInterval(manager, openSession.id, now);
      await manager.update(CareSession, openSession.id, {
        status: CareSessionStatus.CLOSED,
        endedAt: now,
      });
      await this.openNewSession(manager, visit, orgId, now);
      return;
    }

    // Every DSP retains their own visit when joining the client session.
    await manager.update(Visit, visit.id, { careSessionId: openSession.id });

    // Only *other* clocked-in internal DSPs count toward 2:1 / 3:1. A second
    // running visit by the same DSP (duplicate clock-in from another device or
    // tab) must not create a 2:1 interval or confirmation prompts.
    const seenDspIds = new Set<string>();
    const otherDspVisits = activeVisitsInSession.filter((v) => {
      if (!v.dspId || v.dspId === visit.dspId || seenDspIds.has(v.dspId)) {
        return false;
      }
      seenDspIds.add(v.dspId);
      return true;
    });
    if (otherDspVisits.length === 0) {
      return;
    }

    await this.transitionToInternalStaffing(
      manager,
      openSession,
      visit,
      otherDspVisits,
      now,
    );
  }

  private async openNewSession(
    manager: EntityManager,
    visit: Visit,
    orgId: string,
    now: Date,
  ): Promise<CareSession> {
    const session = manager.create(CareSession, {
      orgId,
      clientId: visit.clientId,
      status: CareSessionStatus.OPEN,
      startedAt: now,
    });
    const saved = await manager.save(CareSession, session);

    await manager.update(Visit, visit.id, { careSessionId: saved.id });

    const interval = manager.create(CareStaffingInterval, {
      careSessionId: saved.id,
      ratio: StaffingRatio.ONE_TO_ONE,
      startedAt: now,
    });
    await manager.save(CareStaffingInterval, interval);
    return saved;
  }

  /**
   * Called when a DSP's visit transitions to COMPLETED or CANCELLED.
   * Records the remaining DSP count, or closes the session entirely.
   */
  async onVisitEnded(
    manager: EntityManager,
    visit: Visit,
    _orgId: string,
    endedAt?: Date | string | null,
  ): Promise<void> {
    if (!visit.careSessionId) return;
    await manager.findOne(Patient, {
      where: { id: visit.clientId },
      lock: { mode: 'pessimistic_write' },
    });

    const now = new Date();
    // MED-BUG-09: the DSP stops providing care when they clock out, not when
    // they submit the shift form. Close the staffing interval at the visit's
    // clock-out time so the gap until submit is not billed at 2:1 / 3:1.
    const boundary = resolveIntervalBoundary(endedAt ?? visit.endedAt, now);

    const otherRunning = await manager
      .createQueryBuilder(Visit, 'v')
      .where('v.careSessionId = :sessionId', { sessionId: visit.careSessionId })
      .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('v.endedAt IS NULL')
      .andWhere('v.deletedAt IS NULL')
      .andWhere('v.id != :visitId', { visitId: visit.id })
      .getCount();

    const openInterval = await manager.findOne(CareStaffingInterval, {
      where: { careSessionId: visit.careSessionId, endedAt: IsNull() },
    });
    const openStartedAt = openInterval?.startedAt
      ? new Date(openInterval.startedAt)
      : null;
    // An interval opened after this DSP clocked out never counted them (only
    // visits with no endedAt are counted), so it is still correct as it is.
    const leaverNotInOpenInterval =
      openStartedAt !== null &&
      !Number.isNaN(openStartedAt.getTime()) &&
      openStartedAt.getTime() > boundary.getTime();

    if (otherRunning === 0) {
      // With no open interval the session was already wound down; keep the
      // previous behaviour there rather than moving its end time backwards.
      const closeAt = !openInterval
        ? now
        : leaverNotInOpenInterval
          ? (openStartedAt ?? boundary)
          : boundary;
      await this.closeCurrentInterval(manager, visit.careSessionId, closeAt);
      await manager.update(CareSession, visit.careSessionId, {
        status: CareSessionStatus.CLOSED,
        endedAt: closeAt,
      });
      return;
    }

    if (leaverNotInOpenInterval) return;

    await this.closeCurrentInterval(manager, visit.careSessionId, boundary);
    const interval = manager.create(CareStaffingInterval, {
      careSessionId: visit.careSessionId,
      ratio:
        otherRunning >= 3
          ? StaffingRatio.THREE_TO_ONE
          : otherRunning === 2
            ? StaffingRatio.TWO_TO_ONE
            : StaffingRatio.ONE_TO_ONE,
      startedAt: boundary,
    });
    await manager.save(CareStaffingInterval, interval);
  }

  /**
   * Respond to a 2-to-1 confirmation prompt.
   */
  async respondToConfirmation(
    confirmationId: string,
    dspId: string,
    response: ConfirmationResponse.CONFIRMED | ConfirmationResponse.DENIED,
  ): Promise<TwoToOneConfirmation> {
    const confirmation = await this.confirmationRepo.findOne({
      where: { id: confirmationId, dspId },
    });
    if (!confirmation) {
      throw new Error('Confirmation not found');
    }

    confirmation.response = response;
    confirmation.respondedAt = new Date();
    await this.confirmationRepo.save(confirmation);

    if (response === ConfirmationResponse.DENIED) {
      await this.escalateDiscrepancy(confirmation);
    }

    return confirmation;
  }

  @Cron('*/1 * * * *')
  async sweepExpiredConfirmationsCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.EXPIRED_CONFIRMATIONS_SWEEP,
      () => this.sweepExpiredConfirmations(),
    );
  }

  async sweepExpiredConfirmations(): Promise<void> {
    const now = new Date();
    const expired = await this.confirmationRepo
      .createQueryBuilder('c')
      .where('c.response = :pending', { pending: ConfirmationResponse.PENDING })
      .andWhere('c.deadlineAt <= :now', { now })
      .andWhere('c.escalatedToAdmin = false')
      .getMany();

    for (const confirmation of expired) {
      confirmation.response = ConfirmationResponse.TIMED_OUT;
      confirmation.respondedAt = now;
      await this.confirmationRepo.save(confirmation);
      await this.escalateDiscrepancy(confirmation);
    }
  }

  /**
   * Fetch session detail with intervals and confirmations for a given session ID.
   */
  async getSessionDetail(sessionId: string) {
    return this.sessionRepo.findOne({
      where: { id: sessionId },
      relations: ['intervals', 'visits', 'visits.dsp', 'client'],
    });
  }

  /**
   * Fetch outstanding confirmation for a DSP in a given session.
   */
  async getPendingConfirmation(
    dspId: string,
    careSessionId: string,
  ): Promise<TwoToOneConfirmation | null> {
    const confirmation = await this.confirmationRepo.findOne({
      where: {
        dspId,
        careSessionId,
        response: ConfirmationResponse.PENDING,
      },
    });
    return this.attachStaffingRatio(confirmation);
  }

  /**
   * Fetch any pending confirmation for a DSP across all sessions.
   * Used by the global frontend provider which doesn't know the session ID.
   */
  async getMyPendingConfirmation(
    dspId: string,
  ): Promise<TwoToOneConfirmation | null> {
    const confirmation = await this.confirmationRepo.findOne({
      where: {
        dspId,
        response: ConfirmationResponse.PENDING,
      },
      order: { createdAt: 'DESC' },
    });
    return this.attachStaffingRatio(confirmation);
  }

  /**
   * Get all confirmations for a session (admin view).
   */
  async getSessionConfirmations(
    careSessionId: string,
  ): Promise<TwoToOneConfirmation[]> {
    return this.confirmationRepo.find({
      where: { careSessionId },
      relations: ['dsp', 'visit'],
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * For a page of visits, return which ones actually overlapped a TWO_TO_ONE
   * staffing interval (not merely having a careSessionId from a 1:1 session).
   */
  async getHadTwoToOneCareFlags(
    visits: Array<{
      id: string;
      careSessionId?: string | null;
      startedAt?: Date | string | null;
      endedAt?: Date | string | null;
    }>,
  ): Promise<Map<string, boolean>> {
    const flags = new Map<string, boolean>();
    const withSession = visits.filter((v) => v.careSessionId);
    if (!withSession.length) return flags;

    const sessionIds = Array.from(
      new Set(withSession.map((v) => v.careSessionId!).filter(Boolean)),
    );
    const intervals = await this.intervalRepo
      .createQueryBuilder('i')
      .where('i.careSessionId IN (:...sessionIds)', { sessionIds })
      .andWhere('i.ratio = :ratio', { ratio: StaffingRatio.TWO_TO_ONE })
      .getMany();

    const bySession = new Map<string, CareStaffingInterval[]>();
    for (const interval of intervals) {
      const list = bySession.get(interval.careSessionId) ?? [];
      list.push(interval);
      bySession.set(interval.careSessionId, list);
    }

    const toMs = (value?: Date | string | null): number | null => {
      if (!value) return null;
      const ms = new Date(value).getTime();
      return Number.isNaN(ms) ? null : ms;
    };

    for (const visit of withSession) {
      const visitStart = toMs(visit.startedAt);
      if (visitStart == null) {
        flags.set(visit.id, false);
        continue;
      }
      const visitEnd = toMs(visit.endedAt) ?? Date.now();
      const sessionIntervals = bySession.get(visit.careSessionId!) ?? [];
      const overlapped = sessionIntervals.some((interval) => {
        const iStart = toMs(interval.startedAt);
        if (iStart == null) return false;
        const iEnd = toMs(interval.endedAt) ?? Date.now();
        return visitStart < iEnd && iStart < visitEnd;
      });
      flags.set(visit.id, overlapped);
    }

    return flags;
  }

  /**
   * Get peer visit IDs for a given visit. Returns the other DSP visits
   * in the same open care session (used for peer documentation).
   */
  async getPeerVisitIds(visitId: string): Promise<string[]> {
    const visit = await this.visitRepo.findOne({ where: { id: visitId } });
    if (!visit || !visit.careSessionId) return [];

    const session = await this.sessionRepo.findOne({
      where: { id: visit.careSessionId },
      relations: ['visits', 'visits.dsp'],
    });
    if (!session) return [];

    return session.visits.filter((v) => v.id !== visitId).map((v) => v.id);
  }

  /**
   * Get the active care session for a given visit (used by frontend to check if in 2-to-1).
   */
  async getSessionForVisit(visitId: string): Promise<CareSession | null> {
    const visit = await this.visitRepo.findOne({ where: { id: visitId } });
    if (!visit || !visit.careSessionId) return null;

    return this.sessionRepo.findOne({
      where: { id: visit.careSessionId },
      relations: ['intervals', 'visits', 'visits.dsp'],
    });
  }

  /**
   * DSP-initiated toggle for external 2:1 care. Opens or closes an
   * EXTERNAL TWO_TO_ONE interval on the visit's session.
   */
  async toggleExternalTwoToOne(
    visitId: string,
    dspId: string,
    on: boolean,
  ): Promise<{ careSessionId: string; externalTwoToOne: boolean }> {
    return this.dataSource.transaction(async (manager) => {
      const visit = await manager.findOne(Visit, {
        where: { id: visitId, dspId },
        relations: ['patient'],
      });
      if (!visit) throw new NotFoundException('Visit not found');
      if (visit.status !== SHIFT_STATUS.RUNNING) {
        throw new BadRequestException(
          'External 2:1 toggle is only available on running shifts',
        );
      }
      if (!visit.patient?.allowTwoToOneCare) {
        throw new BadRequestException(
          '2:1 care is not enabled for this client',
        );
      }

      const now = new Date();
      let session = await this.resolveSessionForVisit(manager, visit);

      if (on) {
        if (session) {
          await this.assertExternalTwoToOneAllowed(manager, session);

          const openInterval = await manager.findOne(CareStaffingInterval, {
            where: { careSessionId: session.id, endedAt: IsNull() },
          });
          if (
            openInterval?.ratio === StaffingRatio.TWO_TO_ONE &&
            openInterval.provider === StaffingProvider.EXTERNAL
          ) {
            return { careSessionId: session.id, externalTwoToOne: true };
          }
          await this.closeCurrentInterval(manager, session.id, now);
        } else {
          const newSession = manager.create(CareSession, {
            orgId: visit.orgId,
            clientId: visit.clientId,
            status: CareSessionStatus.OPEN,
            startedAt: now,
          });
          session = await manager.save(CareSession, newSession);
          await manager.update(Visit, visit.id, {
            careSessionId: session.id,
          });
        }

        const interval = manager.create(CareStaffingInterval, {
          careSessionId: session.id,
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.EXTERNAL,
          startedAt: now,
        });
        await manager.save(CareStaffingInterval, interval);
        return { careSessionId: session.id, externalTwoToOne: true };
      }

      // off
      if (!session) {
        return { careSessionId: '', externalTwoToOne: false };
      }

      const openInterval = await manager.findOne(CareStaffingInterval, {
        where: { careSessionId: session.id, endedAt: IsNull() },
      });

      if (
        openInterval?.ratio !== StaffingRatio.TWO_TO_ONE ||
        openInterval.provider !== StaffingProvider.EXTERNAL
      ) {
        return { careSessionId: session.id, externalTwoToOne: false };
      }

      await this.closeCurrentInterval(manager, session.id, now);

      const otherRunning = await manager
        .createQueryBuilder(Visit, 'v')
        .where('v.careSessionId = :sessionId', { sessionId: session.id })
        .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
        .andWhere('v.endedAt IS NULL')
        .andWhere('v.deletedAt IS NULL')
        .getCount();

      if (otherRunning > 0) {
        const oneToOne = manager.create(CareStaffingInterval, {
          careSessionId: session.id,
          ratio: StaffingRatio.ONE_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: now,
        });
        await manager.save(CareStaffingInterval, oneToOne);
      }

      return { careSessionId: session.id, externalTwoToOne: false };
    });
  }

  /**
   * Returns true when the visit's client session has internal (dual-DSP) 2:1 care.
   */
  async isInternalTwoToOneActive(visitId: string): Promise<boolean> {
    const visit = await this.visitRepo.findOne({ where: { id: visitId } });
    if (!visit) return false;

    const session =
      (visit.careSessionId
        ? await this.sessionRepo.findOne({
            where: { id: visit.careSessionId },
          })
        : null) ??
      (await this.sessionRepo.findOne({
        where: {
          orgId: visit.orgId,
          clientId: visit.clientId,
          status: CareSessionStatus.OPEN,
        },
      }));

    if (!session) return false;

    return this.isInternalTwoToOneActiveForSession(session.id);
  }

  /**
   * Returns true if the visit currently has an EXTERNAL TWO_TO_ONE interval open.
   */
  async isExternalTwoToOneActive(visitId: string): Promise<boolean> {
    const visit = await this.visitRepo.findOne({ where: { id: visitId } });
    if (!visit?.careSessionId) return false;

    const openInterval = await this.intervalRepo.findOne({
      where: {
        careSessionId: visit.careSessionId,
        ratio: StaffingRatio.TWO_TO_ONE,
        provider: StaffingProvider.EXTERNAL,
        endedAt: IsNull(),
      },
    });
    return !!openInterval;
  }

  /**
   * Returns all EXTERNAL TWO_TO_ONE intervals for a visit's session.
   */
  async getExternalTwoToOneIntervals(
    visitId: string,
  ): Promise<{ startedAt: string; endedAt: string | null }[]> {
    const visit = await this.visitRepo.findOne({ where: { id: visitId } });
    if (!visit?.careSessionId) return [];

    const intervals = await this.intervalRepo.find({
      where: {
        careSessionId: visit.careSessionId,
        ratio: StaffingRatio.TWO_TO_ONE,
        provider: StaffingProvider.EXTERNAL,
      },
      order: { startedAt: 'ASC' },
    });

    return intervals.map((i) => ({
      startedAt: i.startedAt.toISOString(),
      endedAt: i.endedAt ? i.endedAt.toISOString() : null,
    }));
  }

  private async attachStaffingRatio(
    confirmation: TwoToOneConfirmation | null,
  ): Promise<TwoToOneConfirmation | null> {
    if (!confirmation) return null;
    const interval = await this.intervalRepo.findOne({
      where: { careSessionId: confirmation.careSessionId, endedAt: IsNull() },
    });
    confirmation.staffingRatio = interval?.ratio ?? StaffingRatio.TWO_TO_ONE;
    return confirmation;
  }

  // ─── Private Helpers ────────────────────────────────────────────────

  private async transitionToInternalStaffing(
    manager: EntityManager,
    session: CareSession,
    incomingVisit: Visit,
    existingVisits: Visit[],
    now: Date,
  ): Promise<void> {
    await this.closeCurrentInterval(manager, session.id, now);

    const interval = manager.create(CareStaffingInterval, {
      careSessionId: session.id,
      ratio:
        existingVisits.length >= 2
          ? StaffingRatio.THREE_TO_ONE
          : StaffingRatio.TWO_TO_ONE,
      provider: StaffingProvider.INTERNAL,
      startedAt: now,
    });
    await manager.save(CareStaffingInterval, interval);

    const deadline = new Date(
      now.getTime() + CONFIRMATION_DEADLINE_MINUTES * 60_000,
    );

    for (const existingVisit of existingVisits) {
      const existingConfirmation = manager.create(TwoToOneConfirmation, {
        careSessionId: session.id,
        visitId: existingVisit.id,
        dspId: existingVisit.dspId,
        role: ConfirmationRole.EXISTING_DSP,
        response: ConfirmationResponse.PENDING,
        deadlineAt: deadline,
      });
      await manager.save(TwoToOneConfirmation, existingConfirmation);
    }

    const incomingConfirmation = manager.create(TwoToOneConfirmation, {
      careSessionId: session.id,
      visitId: incomingVisit.id,
      dspId: incomingVisit.dspId,
      role: ConfirmationRole.INCOMING_DSP,
      response: ConfirmationResponse.PENDING,
      deadlineAt: deadline,
    });
    await manager.save(TwoToOneConfirmation, incomingConfirmation);

    const clientName = await this.resolveClientName(manager, session.clientId);

    const ratioLabel = existingVisits.length >= 2 ? '3 to 1' : '2 to 1';
    for (const existingVisit of existingVisits) {
      void this.notificationService
        .saveAndEmitNotification(existingVisit.dspId, {
          event: NotificatinEvent.TWO_TO_ONE_CONFIRM_REQUEST,
          title: `${ratioLabel} Confirmation`,
          message: `Please confirm a change to ${ratioLabel} for "${clientName}".`,
          status: NotificationStatus.UNREAD,
        })
        .catch(() => undefined);
    }
    void this.notificationService
      .saveAndEmitNotification(incomingVisit.dspId, {
        event: NotificatinEvent.TWO_TO_ONE_CONFIRM_REQUEST,
        title: `${ratioLabel} Confirmation`,
        message: `Confirm this is ${ratioLabel} care.`,
        status: NotificationStatus.UNREAD,
      })
      .catch(() => undefined);
  }

  private async resolveSessionForVisit(
    manager: EntityManager,
    visit: Visit,
  ): Promise<CareSession | null> {
    if (visit.careSessionId) {
      const linked = await manager.findOne(CareSession, {
        where: { id: visit.careSessionId },
      });
      if (linked) return linked;
    }

    // Serialize the interval change with other clock-ins/outs for this client.
    await manager.findOne(Patient, {
      where: { id: visit.clientId },
      lock: { mode: 'pessimistic_write' },
    });
    const openSession = await manager.findOne(CareSession, {
      where: {
        orgId: visit.orgId,
        clientId: visit.clientId,
        status: CareSessionStatus.OPEN,
      },
    });

    if (openSession) {
      await manager.update(Visit, visit.id, {
        careSessionId: openSession.id,
      });
      visit.careSessionId = openSession.id;
      return openSession;
    }

    return null;
  }

  private async isInternalTwoToOneActiveForSession(
    sessionId: string,
  ): Promise<boolean> {
    const internalInterval = await this.intervalRepo.findOne({
      where: {
        careSessionId: sessionId,
        ratio: StaffingRatio.TWO_TO_ONE,
        provider: StaffingProvider.INTERNAL,
        endedAt: IsNull(),
      },
    });
    if (internalInterval) return true;

    const runningCount = await this.visitRepo
      .createQueryBuilder('v')
      .where('v.careSessionId = :sessionId', { sessionId })
      .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('v.endedAt IS NULL')
      .andWhere('v.deletedAt IS NULL')
      .getCount();

    return runningCount >= 2;
  }

  private async assertExternalTwoToOneAllowed(
    manager: EntityManager,
    session: CareSession,
  ): Promise<void> {
    const internalInterval = await manager.findOne(CareStaffingInterval, {
      where: {
        careSessionId: session.id,
        ratio: StaffingRatio.TWO_TO_ONE,
        provider: StaffingProvider.INTERNAL,
        endedAt: IsNull(),
      },
    });
    if (internalInterval) {
      throw new ConflictException(
        'Cannot enable external 2:1 while internal 2:1 is active',
      );
    }

    const runningCount = await manager
      .createQueryBuilder(Visit, 'v')
      .where('v.careSessionId = :sessionId', { sessionId: session.id })
      .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('v.endedAt IS NULL')
      .andWhere('v.deletedAt IS NULL')
      .getCount();

    if (runningCount >= 2) {
      throw new ConflictException(
        'Cannot enable external 2:1 while internal 2:1 is active',
      );
    }
  }

  private async closeCurrentInterval(
    manager: EntityManager,
    sessionId: string,
    endedAt: Date,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(CareStaffingInterval)
      .set({ endedAt })
      .where('careSessionId = :sessionId', { sessionId })
      .andWhere('endedAt IS NULL')
      .execute();
  }

  private async escalateDiscrepancy(
    confirmation: TwoToOneConfirmation,
  ): Promise<void> {
    if (confirmation.escalatedToAdmin) return;

    confirmation.escalatedToAdmin = true;
    await this.confirmationRepo.save(confirmation);

    const session = await this.sessionRepo.findOne({
      where: { id: confirmation.careSessionId },
      relations: ['visits', 'visits.dsp'],
    });
    if (!session) return;

    const visitIds = session.visits.map((v) => v.id);
    const dspNames = session.visits
      .filter((v) => v.dsp)
      .map((v) => `${v.dsp.firstName || ''} ${v.dsp.lastName || ''}`.trim());

    if (confirmation.role === ConfirmationRole.INCOMING_DSP) {
      const existingVisit = session.visits.find(
        (v) =>
          v.id !== confirmation.visitId && v.status === SHIFT_STATUS.RUNNING,
      );
      if (existingVisit) {
        const clientName = await this.resolveClientNameFromRepo(
          session.clientId,
        );
        void this.notificationService
          .saveAndEmitNotification(existingVisit.dspId, {
            event: NotificatinEvent.TWO_TO_ONE_STILL_CLOCKED_IN,
            title: 'Still Clocked In',
            message: `You are still clocked in to "${clientName}". Please clock out if this is not a 2-1.`,
            status: NotificationStatus.UNREAD,
          })
          .catch(() => undefined);
      }
    }

    const clientName = await this.resolveClientNameFromRepo(session.clientId);
    const respondingDsp =
      dspNames.find((_, i) => session.visits[i]?.id === confirmation.visitId) ||
      'Unknown DSP';
    const responseLabel =
      confirmation.response === ConfirmationResponse.TIMED_OUT
        ? 'did not respond within 5 minutes'
        : 'denied the 2-to-1';

    await this.actionItemService.createAlertIfNotExists({
      orgId: session.orgId,
      alertType: AlertType.TWO_TO_ONE_DISCREPANCY,
      visitId: confirmation.visitId,
      clientId: session.clientId,
      title: '2-1 discrepancy. Please see attached.',
      details: `Client: ${clientName}. ${respondingDsp} (${confirmation.role === ConfirmationRole.INCOMING_DSP ? 'incoming' : 'existing'} DSP) ${responseLabel}. All DSPs on session: ${dspNames.join(' & ')}.`,
      priority: ActionItemPriority.HIGH,
      context: {
        careSessionId: session.id,
        visitIds,
        dspNames,
        clientName,
        respondingDsp,
        confirmationId: confirmation.id,
        confirmationRole: confirmation.role,
        confirmationResponse: confirmation.response,
        respondedAt: confirmation.respondedAt?.toISOString() ?? null,
      },
    });
  }

  private async resolveClientName(
    manager: EntityManager,
    clientId: string,
  ): Promise<string> {
    const patient = await manager.findOne(Patient, {
      where: { id: clientId },
      select: ['firstName', 'lastName'],
    });
    return patient
      ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim()
      : 'your client';
  }

  private async resolveClientNameFromRepo(clientId: string): Promise<string> {
    const patient = await this.patientRepo.findOne({
      where: { id: clientId },
      select: ['firstName', 'lastName'],
    });
    return patient
      ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim()
      : 'your client';
  }

  /**
   * Closes a care session if it has no remaining RUNNING visits.
   * Called when a stale visit is auto-cancelled by the resolution cron.
   */
  async closeSessionIfNoRunningVisits(
    careSessionId: string,
    excludeVisitId: string,
  ): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { id: careSessionId, status: CareSessionStatus.OPEN },
    });
    if (!session) return;

    const remainingRunning = await this.visitRepo
      .createQueryBuilder('v')
      .where('v.careSessionId = :sessionId', { sessionId: careSessionId })
      .andWhere('v.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('v.endedAt IS NULL')
      .andWhere('v.deletedAt IS NULL')
      .andWhere('v.id != :excludeVisitId', { excludeVisitId })
      .getCount();

    if (remainingRunning === 0) {
      const now = new Date();
      await this.sessionRepo.update(careSessionId, {
        status: CareSessionStatus.CLOSED,
        endedAt: now,
      });

      await this.intervalRepo
        .createQueryBuilder()
        .update(CareStaffingInterval)
        .set({ endedAt: now })
        .where('careSessionId = :sessionId', { sessionId: careSessionId })
        .andWhere('endedAt IS NULL')
        .execute();

      this.logger.log(
        `[closeSessionIfNoRunningVisits] Closed care session ${careSessionId} — no remaining RUNNING visits`,
      );
    }
  }
}
