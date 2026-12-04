/* eslint-disable @typescript-eslint/no-base-to-string */
import { VISIT_LIST_SORT_COLUMNS } from '@common/constants/list-sort.constants';
import {
  resolveListSortColumn,
  resolveListSortOrder,
} from '@common/dto/list-sort-query.helpers';
import { assertDspClockInAllowed } from './dsp-clock-in-gate';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isCompletedShiftLocked } from '@common/utils/completed-shift-lock.util';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import {
  buildLongShiftClockOutMessage,
  shouldFireLongShiftAlert,
} from '@common/utils/duration.util';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AiValidationStatus,
  DocumentationStatus,
  MileageReviewStatus,
  Visit,
  eXPRESMileageClassification,
  eXPRESServiceClassification,
} from './entities/visit.entity';
import {
  buildAiValidateSubmitDraftUpdate,
  buildAiValidationSubmitResult,
  canFinalizeShiftWithAiValidation,
} from './visit-ai-validation.util';
import {
  assertEndAfterStart,
  evaluateClientTimeOverlap,
  maxConcurrentSlotsForClient,
} from './visit-time-overlap.util';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import {
  DSP_VISIT_LIST_DEFAULT_LIMIT,
  MODIFIED_VISITS_PAGE_LIMIT,
  VISIT_HISTORY_DEFAULT_LIMIT,
  buildHistoryPageMeta,
  needsTrackingLogs,
  resolveDeltaSyncedAt,
  resolveHistoryPage,
  withoutRelationColumns,
} from './visit-history-page.util';
import { Patient } from '../patient/entities/patient.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { AiValidateSubmitDto } from './dto/ai-validate-submit.dto';
import { CreateVisitDto } from './dto/create-visit.dto';
import { UpdateVisitDto } from './dto/update-visit.dto';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import moment from 'moment';
import { User } from '@modules/user/entities/user.entity';
import { combineName, successResponse } from '@common/utils';
import * as fs from 'fs';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import {
  ACTIVITY_LOGS,
  Roles,
  SHIFT_STATUS,
  UserStatus,
} from '@common/constants';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { ActionItemStatus } from '@modules/action-item/entities/action-item.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { isUuidSegment } from '@modules/files/upload-destination.util';
import {
  SyncRejection,
  SyncRejectionKind,
} from './entities/sync-rejection.entity';
import {
  BulkVisitSyncResult,
  SyncFailure,
  clientFacingReason,
  describeSyncFailure,
  isClientVisitIdConflict,
  normalizeClientVisitId,
  summarizeBulkSync,
} from './visit-bulk-sync.util';

import { ConfigService } from '@nestjs/config';
import { MediaUploadService } from '@shared/storage';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import {
  VisitBreakInterval,
  VisitBreakType,
} from './entities/visit-break-interval.entity';
import { BillingExport } from './entities/billing-export.entity';
import { BillingExportItem } from './entities/billing-export-item.entity';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { NotificationService } from '@modules/notification/notification.service';
import { EmailAlertService } from '@modules/notification/email-alert/email-alert.service';
import { WorkflowEngineService } from '@modules/workflow/workflow-engine.service';
import { TargetObject, TriggerType } from '@modules/workflow/types';
import { PatientHoursService } from '@modules/patient/patient-hours.service';
import { RemainingHoursAlertsService } from '@modules/remaining-hours-alerts/remaining-hours-alerts.service';
import { PatientMilesService } from '@modules/patient/patient-miles.service';
import { ShiftCarePlanService } from '@modules/shift-care-plan/shift-care-plan.service';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { AiAssistService } from '@modules/ai-assist/ai-assist.service';
import { IncidentCreationService } from '@modules/ai-assist/incident-creation.service';
import { IncidentKeywordScanService } from '@modules/incident-keyword/incident-keyword-scan.service';
import { ShiftSummaryClient } from '@modules/ai-assist/shift-summary.client';
import { BlackoutTimeService } from '@modules/blackout-time/blackout-time.service';
import { ClientCareChangeService } from '@modules/client-care-change/client-care-change.service';
import type { BlackoutExceptionRequest } from '@modules/blackout-time/entities/blackout-exception-request.entity';
import { CareSessionService } from './care-session.service';
import { CareStaffingInterval } from './entities/care-staffing-interval.entity';
import { netIntervalMs, toBreakRanges } from './interval-overlap.util';
import { deriveDominantServiceClassification } from '@modules/integrations/eXPRES-export.util';
import {
  FamilyShiftFreeformNote,
  FamilyShiftFreeformNoteScope,
} from '@modules/family-portal/entities/family-shift-freeform-note.entity';
import { TimeCardAdjustmentRequest } from '@modules/time-card-adjustment/entities/time-card-adjustment-request.entity';
import { TimeCardAdjustmentRequestSource } from '@modules/time-card-adjustment/entities/time-card-adjustment-request-source.enum';
import { TimeCardAdjustmentStatus } from '@modules/time-card-adjustment/entities/time-card-adjustment-status.enum';
import { assertShiftEditAllowed } from './visit-status-transition.util';
import {
  ADMIN_SHIFT_LOG,
  hasAdminTime,
  isAdminTimeReasonMissing,
  resolveIsAdminOnly,
} from './admin-time.util';
import {
  BILLING_NOT_READY_CODE,
  BillingReadinessIssue,
  BillingStatusLabel,
  FlaggedTimesheet,
  buildBillingNotReadyMessage,
  buildFlaggedTimesheet,
  billingStatusLabel,
  describeBillingReadinessIssues,
  getBillingReadinessIssues,
  hasRequiredShiftNotes,
  hasValidGeo as hasValidBillingGeo,
  resolveGeoInOut,
  shiftNotesTooShortMessage,
} from './billing-readiness.util';

/**
 * Statuses that count towards "total completed". Approval happens after
 * completion, so an approved visit must not drop out of the total.
 */
export const COMPLETED_VISIT_STATUSES = [
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.APPROVED,
];

/**
 * MED-BUG-03: skip reason recorded when the reconciler finds nothing to
 * deduct (zero billable hours or an admin-only shift).
 */
export const RECONCILE_SKIP_NO_BILLABLE_HOURS =
  'No billable hours to deduct (zero-length or admin-only shift)';

/**
 * MED-BUG-12: statuses left out of the admin visit statistics. None of them
 * is worked time: cancelled shifts (including the 48-hour auto-cancel, whose
 * endedAt is the cron run), drafts, queued clock-ins and future schedules.
 */
export const VISIT_STATS_EXCLUDED_STATUSES = [
  SHIFT_STATUS.CANCELLED,
  SHIFT_STATUS.DRAFT,
  SHIFT_STATUS.PENDING_CLOCKIN,
  SHIFT_STATUS.SCHEDULED,
];

/** Date-of-service expression shared by the visit list and its statistics. */
export const VISIT_SERVICE_DATE_SQL =
  'COALESCE(visit.dateOfService, visit.startedAt)';

/**
 * Seconds of lunch, break and Admin time inside a visit, each interval clamped
 * to the shift window and the total capped at the shift length.
 */
export const VISIT_STATS_BREAK_SECONDS_SQL = `LEAST(
  EXTRACT(EPOCH FROM (visit.endedAt - visit.startedAt)),
  COALESCE((
    SELECT SUM(GREATEST(0, EXTRACT(EPOCH FROM (
      LEAST(vbi.ended_at, visit.endedAt) - GREATEST(vbi.started_at, visit.startedAt)
    ))))
    FROM visit_break_intervals vbi
    WHERE vbi.visit_id = visit.id
  ), 0)
)`;

const SHIFT_LOG_STATE = {
  START: 'START',
  END: 'END',
  SUBMITTED: 'SUBMITTED',
  LUNCH_START: 'LUNCH_START',
  LUNCH_END: 'LUNCH_END',
  BREAK_START: 'BREAK_START',
  BREAK_END: 'BREAK_END',
  ADMIN_START: ADMIN_SHIFT_LOG.ADMIN_START,
  ADMIN_END: ADMIN_SHIFT_LOG.ADMIN_END,
} as const;

type SyncedVisitPair = {
  source: CreateVisitDto | UpdateVisitDto;
  visit: Visit;
  /** Status before the upsert; null for a brand-new visit. */
  previousStatus: string | null;
};

/**
 * A clock-out's hours deduction, worked out before anything is persisted so
 * it can be written in the same transaction as the COMPLETED status.
 */
type PlannedHoursDeduction = {
  amount: number;
  month: string;
  poolBreakdown?: Record<string, number>;
  /** hours_subtracted is true but no active ledger row backs it. */
  resetStaleFlag: boolean;
  /** forceSubmit / Proceed Anyway: the balance may go negative. */
  allowOverflow: boolean;
};

type PlannedMileageDeduction = {
  amount: number;
  month: string;
};

type ShiftLogPayload = {
  latitude?: number | string | null;
  longitude?: number | string | null;
  ipAddress?: string | null;
  status?: string;
  timestamp?: string | Date;
  /** Offline break event id; kept so a replayed event is still recognised. */
  clientRequestId?: string | null;
};

type BillingReportRow = {
  visitId: string;
  dspName: string;
  clientName: string;
  shiftStartDate: Date | null;
  geoIn: string;
  geoOut: string;
  clockInTime: Date | null;
  clockOutTime: Date | null;
  totalTime: string;
  notes: string;
  readyToBill: boolean;
  billingStatus: BillingStatusLabel;
  flags: BillingReadinessIssue[];
  exportCount: number;
  lastExportedAt: Date | null;
  previouslyExported: boolean;
};

const VISIT_FIELD_UPDATE_FIELDS: (keyof Visit)[] = [
  'status',
  'clientId',
  'dspId',
  'scheduledStartAt',
  'scheduledEndAt',
  'dateOfService',
  'startedAt',
  'endedAt',
  'submittedAt',
  'serviceType',
  'notes',
  'runningAlertCount',
  'attestation',
  'clientPresent',
  'clientPresentNote',
  'followUp',
  'followUpNote',
  'medicationReviewed',
  'medicationReviewedNote',
  'medicationSupportProvided',
  'safetyCheck',
  'safetyCheckNote',
];

function normalizeWorkflowCompareValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

function buildChangedFields<T extends Record<string, unknown>>(
  previous: T,
  current: T,
  fields: string[],
): Record<string, { oldValue: unknown; newValue: unknown }> {
  return fields.reduce<
    Record<string, { oldValue: unknown; newValue: unknown }>
  >((acc, field) => {
    const oldValue = normalizeWorkflowCompareValue(previous[field]);
    const newValue = normalizeWorkflowCompareValue(current[field]);
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      acc[field] = { oldValue, newValue };
    }
    return acc;
  }, {});
}

@Injectable()
export class VisitService {
  private readonly logger = new Logger(VisitService.name);

  constructor(
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,

    @InjectRepository(Organization)
    private readonly orgRepository: Repository<Organization>,

    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,

    @InjectRepository(User)
    private readonly userRepository: Repository<User>,

    @InjectRepository(VisitTrackingLog)
    private readonly visitTrackingLogRepository: Repository<VisitTrackingLog>,

    @InjectRepository(VisitBreakInterval)
    private readonly visitBreakIntervalRepository: Repository<VisitBreakInterval>,

    @InjectRepository(SyncRejection)
    private readonly syncRejectionRepository: Repository<SyncRejection>,

    @InjectRepository(BillingExportItem)
    private readonly billingExportItemRepository: Repository<BillingExportItem>,

    @InjectRepository(TimeCardAdjustmentRequest)
    private readonly timeCardAdjustmentRequestRepository: Repository<TimeCardAdjustmentRequest>,

    @InjectRepository(FamilyShiftFreeformNote)
    private readonly familyShiftFreeformNoteRepository: Repository<FamilyShiftFreeformNote>,

    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly activityLogger: ActivityLogsService,
    private readonly notificationService: NotificationService,
    private readonly emailAlertService: EmailAlertService,
    private readonly workflowEngine: WorkflowEngineService,
    private readonly actionItemService: ActionItemService,
    private readonly patientHoursService: PatientHoursService,
    private readonly remainingHoursAlertsService: RemainingHoursAlertsService,
    private readonly patientMilesService: PatientMilesService,
    private readonly shiftCarePlanService: ShiftCarePlanService,
    private readonly aiAssistService: AiAssistService,
    private readonly incidentCreationService: IncidentCreationService,
    private readonly incidentKeywordScanService: IncidentKeywordScanService,
    private readonly shiftSummaryClient: ShiftSummaryClient,
    private readonly eventEmitter: EventEmitter2,
    private readonly blackoutTimeService: BlackoutTimeService,
    private readonly clientCareChangeService: ClientCareChangeService,
    private readonly careSessionService: CareSessionService,
    private readonly mediaUpload: MediaUploadService,
  ) {}

  private async assertCareChangeAckForNewClockIn(params: {
    orgId: string;
    clientId: string;
    dspId: string;
  }): Promise<void> {
    await this.clientCareChangeService.assertClockInAllowed(params);
  }

  private triggerAiGenerationIfEligible(
    visitId: string,
    orgId: string,
    newStatus: string,
    previousStatus: string,
    userId?: string,
  ): void {
    const autoGenerate =
      this.configService.get<boolean>('shiftSummary.autoGenerate') !== false;
    if (!autoGenerate) return;

    const becameEligible =
      (newStatus === SHIFT_STATUS.COMPLETED ||
        newStatus === SHIFT_STATUS.IN_REVIEW) &&
      previousStatus !== newStatus;
    if (!becameEligible) return;

    void this.aiAssistService
      .generateForShift(visitId, orgId, userId)
      .catch((err: Error) =>
        this.logger.warn(
          `AI generation skipped/failed for visit ${visitId}: ${err.message}`,
        ),
      );
  }

  private getShiftDurationHours(visit: {
    scheduledStartAt?: Date | string | null;
    scheduledEndAt?: Date | string | null;
    startedAt?: Date | string | null;
    endedAt?: Date | string | null;
  }): number {
    let start = visit.scheduledStartAt;
    let end = visit.scheduledEndAt;
    if (!start || !end) {
      start = visit.startedAt ?? start;
      end = visit.endedAt ?? end;
    }
    if (!start || !end) return 0;
    const diffMs = new Date(end).getTime() - new Date(start).getTime();
    if (diffMs <= 0) return 0;
    return diffMs / (1000 * 60 * 60);
  }

  /** Sum lunch + break + Admin interval durations in hours (overlaps merged). */
  private sumBreakDurationHours(intervals: VisitBreakInterval[]): number {
    return toBreakRanges(intervals).reduce((total, interval) => {
      return total + (interval.end - interval.start) / (1000 * 60 * 60);
    }, 0);
  }

  /** DSP Billable Time = shift duration minus lunch, break, and Admin time. */
  private getBillableDurationHours(
    visit: {
      isAdminOnly?: boolean | null;
      scheduledStartAt?: Date | string | null;
      scheduledEndAt?: Date | string | null;
      startedAt?: Date | string | null;
      endedAt?: Date | string | null;
    },
    breakIntervals: VisitBreakInterval[],
  ): number {
    if (visit.isAdminOnly) return 0;
    const shiftHours = this.getShiftDurationHours(visit);
    const breakHours = this.sumBreakDurationHours(breakIntervals);
    return Math.max(0, shiftHours - breakHours);
  }

  /**
   * Split a visit's billable hours into per-pool buckets using the
   * care-staffing intervals. Returns { ONE_TO_ONE: hours, TWO_TO_ONE: hours }.
   */
  private async computePoolBreakdown(
    visit: {
      id: string;
      careSessionId?: string | null;
      startedAt?: Date | string | null;
      endedAt?: Date | string | null;
    },
    breakIntervals: VisitBreakInterval[],
  ): Promise<Record<string, number>> {
    if (!visit.careSessionId || !visit.startedAt || !visit.endedAt) {
      return {};
    }

    const intervals = await this.dataSource
      .getRepository(CareStaffingInterval)
      .find({ where: { careSessionId: visit.careSessionId } });

    if (!intervals.length) return {};

    const visitStart = new Date(visit.startedAt).getTime();
    const visitEnd = new Date(visit.endedAt).getTime();
    if (visitStart >= visitEnd) return {};

    const breakRanges = toBreakRanges(breakIntervals);
    const poolMinutes: Record<string, number> = {};

    for (const interval of intervals) {
      const ms = netIntervalMs(interval, visitStart, visitEnd, breakRanges);
      if (ms <= 0) continue;

      const poolKey = interval.ratio;
      poolMinutes[poolKey] = (poolMinutes[poolKey] ?? 0) + ms / (1000 * 60);
    }

    const poolHours: Record<string, number> = {};
    for (const [key, minutes] of Object.entries(poolMinutes)) {
      const hours = Math.round((minutes / 60) * 100) / 100;
      if (hours > 0) poolHours[key] = hours;
    }
    return poolHours;
  }

  private async getBillableDurationHoursForVisitId(
    visitId: string,
  ): Promise<number> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) return 0;
    const breakIntervals = await this.visitBreakIntervalRepository.find({
      where: { visitId },
    });
    return this.getBillableDurationHours(visit, breakIntervals);
  }

  /**
   * Rebuilds a shift's break intervals from its stored tracking logs. Used
   * after a single break event is recorded (offline break sync).
   */
  async refreshBreakIntervalsFromLogs(visitId: string): Promise<void> {
    await this.syncBreakIntervalsFromVisitLogs(visitId, false);
  }

  private async syncBreakIntervalsFromVisitLogs(
    visitId: string,
    requireClosedIntervals: boolean,
  ): Promise<void> {
    const allShiftLogs = (await this.visitTrackingLogRepository.find({
      where: { shiftId: visitId },
      order: { timestamp: 'ASC' },
    })) as unknown as ShiftLogPayload[];
    if (allShiftLogs.length === 0) return;
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
      select: ['id', 'endedAt'],
    });
    await this.replaceBreakIntervals(
      visitId,
      allShiftLogs,
      requireClosedIntervals,
      visit?.endedAt,
    );
  }

  /**
   * The break intervals a completion *would* end up with, computed without
   * writing anything.
   *
   * Mirrors the post-persist path: incoming shift logs replace the stored ones,
   * so they define the intervals; with no incoming logs the stored tracking
   * logs are rebuilt instead, and with no logs at all the saved intervals
   * already stand. Lets the hours check run before the status is persisted.
   */
  private async projectBreakIntervals(
    visitId: string,
    incomingShiftLogs: ShiftLogPayload[],
    requireClosedIntervals: boolean,
    endedAt?: Date | string | null,
  ): Promise<VisitBreakInterval[]> {
    const sourceLogs = incomingShiftLogs.length
      ? incomingShiftLogs
      : ((await this.visitTrackingLogRepository.find({
          where: { shiftId: visitId },
          order: { timestamp: 'ASC' },
        })) as unknown as ShiftLogPayload[]);

    if (!sourceLogs.length) {
      return this.visitBreakIntervalRepository.find({ where: { visitId } });
    }

    return this.buildBreakIntervals(
      visitId,
      sourceLogs,
      requireClosedIntervals,
      endedAt,
    ) as VisitBreakInterval[];
  }

  private async assertBillableHoursAvailable(
    visit: {
      clientId: string;
      orgId: string;
      startedAt: Date;
      endedAt: Date;
      scheduledStartAt?: Date | string | null;
      scheduledEndAt?: Date | string | null;
    },
    breakIntervals: VisitBreakInterval[] = [],
    options?: { allowHoursOverflow?: boolean },
  ): Promise<void> {
    const hoursToSubtract =
      Math.round(this.getBillableDurationHours(visit, breakIntervals) * 100) /
      100;

    if (hoursToSubtract <= 0) return;

    const visitMonth = moment(visit.endedAt).utc().format('YYYY-MM');
    const clientAvailableHours =
      await this.patientHoursService.getBalanceForMonth(
        visit.clientId,
        visit.orgId,
        visitMonth,
      );
    if (
      hoursToSubtract > clientAvailableHours &&
      !options?.allowHoursOverflow
    ) {
      throw new BadRequestException(
        `Cannot submit shift: billable hours (${hoursToSubtract.toFixed(2)}) exceed available hours (${clientAvailableHours.toFixed(2)}).`,
      );
    }
  }

  private async triggerRemainingHoursAlertsIfEligible(
    visit: {
      id: string;
      clientId: string;
      orgId: string;
      dspId?: string | null;
    },
    monthKey: string,
  ): Promise<void> {
    if (!visit.dspId || !visit.clientId || !visit.orgId) return;

    try {
      await this.remainingHoursAlertsService.checkAndTriggerAlerts({
        patientId: visit.clientId,
        orgId: visit.orgId,
        visitId: visit.id,
        dspId: visit.dspId,
        monthKey,
      });
    } catch {
      // Non-blocking: shift updates must succeed even if alert dispatch fails
    }
  }

  private async applyBillableHoursDeductionIfEligible(
    visitId: string,
    status: string,
    actorUserId?: string,
    options?: { allowHoursOverflow?: boolean },
  ): Promise<void> {
    if (status !== SHIFT_STATUS.COMPLETED) return;

    try {
      await this.syncBreakIntervalsFromVisitLogs(visitId, true);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
    }

    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit?.startedAt || !visit?.endedAt) return;
    if (visit.isAdminOnly) return;

    if (visit.hoursSubtracted) {
      const priorDeduction =
        await this.patientHoursService.hasClockInDeductionForVisit(visitId);
      if (priorDeduction) return;
      await this.visitRepository.update(visitId, { hoursSubtracted: false });
    }

    const breakIntervals = await this.visitBreakIntervalRepository.find({
      where: { visitId },
    });
    await this.assertBillableHoursAvailable(visit, breakIntervals, options);
    const hoursToSubtract =
      Math.round(this.getBillableDurationHours(visit, breakIntervals) * 100) /
      100;

    if (hoursToSubtract <= 0) return;

    const visitMonth = moment(visit.endedAt).utc().format('YYYY-MM');

    // Per-pool deductions based on care-staffing intervals
    const poolBreakdown = await this.computePoolBreakdown(
      visit,
      breakIntervals,
    );

    await this.patientHoursService.applyClockInDeduction(
      visit.clientId,
      hoursToSubtract,
      visitId,
      actorUserId ?? visit.dspId ?? undefined,
      visitMonth,
      Object.keys(poolBreakdown).length > 0 ? poolBreakdown : undefined,
    );

    await this.afterHoursDeducted(visit, visitMonth);
  }

  /** Non-blocking alerts that follow a successful hours deduction. */
  private async afterHoursDeducted(
    visit: {
      id: string;
      clientId: string;
      orgId: string;
      dspId?: string | null;
    },
    visitMonth: string,
  ): Promise<void> {
    // MED-BUG-05: fire and forget. SMTP used to be awaited inside clock-out,
    // holding the request for up to the mail timeout.
    void Promise.resolve()
      .then(() =>
        this.emailAlertService.checkAndTriggerLowHoursAlert(visit.clientId),
      )
      .catch((err) =>
        this.logger?.warn(
          `Low-hours alert failed for client ${visit.clientId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ),
      );

    if (visit.dspId) {
      await this.triggerRemainingHoursAlertsIfEligible(visit, visitMonth);
    }
  }

  /**
   * CRIT-BUG-03: persists a clock-out and its hours / mileage deductions in one
   * transaction. If the balance no longer covers the shift (it changed after
   * the pre-check) the transaction rolls back, so the visit is not left
   * COMPLETED without a deduction and nothing downstream (queue activation,
   * care session close, workflows) has run yet.
   *
   * Lock order matches the ledger: Patient, then visits, then buckets.
   */
  private async persistVisitWithCompletionDeductions(
    visitId: string,
    payLoad: Record<string, unknown>,
    clientId: string,
    hours: PlannedHoursDeduction | null,
    mileage: PlannedMileageDeduction | null,
    actorUserId?: string,
  ): Promise<{ hours: boolean; mileage: boolean }> {
    return this.dataSource.transaction(async (manager) => {
      // Patient first, then visits, then buckets: the ledger's lock order.
      // Not fatal when absent; the deduction helpers then write nothing.
      await manager.findOne(Patient, {
        where: { id: clientId },
        lock: { mode: 'pessimistic_write' },
      });

      const update: Record<string, unknown> = { ...payLoad };
      if (hours) {
        // A shift reaching COMPLETED here is either deducted below or the
        // whole transaction fails, so an old skip reason no longer applies.
        update.hoursReconcileSkipReason = null;
        if (hours.resetStaleFlag) update.hoursSubtracted = false;
      }
      await manager.getRepository(Visit).update(visitId, update);

      let hoursApplied = false;
      if (hours) {
        hoursApplied =
          await this.patientHoursService.applyClockInDeductionWithManager(
            manager,
            clientId,
            hours.amount,
            visitId,
            actorUserId,
            hours.month,
            hours.poolBreakdown,
            { rejectIfExceedsBalance: !hours.allowOverflow },
          );
      }

      let mileageApplied = false;
      if (mileage) {
        mileageApplied =
          await this.patientMilesService.applyMileageDeductionWithManager(
            manager,
            clientId,
            mileage.amount,
            visitId,
            actorUserId,
            mileage.month,
          );
      }

      return { hours: hoursApplied, mileage: mileageApplied };
    });
  }

  private async applyMileageDeductionIfEligible(
    visitId: string,
    status: string,
    actorUserId?: string,
    previousMileageAmount?: number | null,
  ): Promise<void> {
    if (status !== SHIFT_STATUS.COMPLETED) return;

    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) return;

    const mileageAmount = this.parseMileageAmount(visit.mileageAmount);
    const visitMonth = moment(visit.endedAt ?? visit.startedAt ?? new Date())
      .utc()
      .format('YYYY-MM');

    if (mileageAmount == null) {
      if (visit.mileageSubtracted) {
        const milesToRefund =
          await this.patientMilesService.getNetDeductionForVisit(visitId);
        if (milesToRefund > 0) {
          await this.patientMilesService.refundMileageDeduction(
            visit.clientId,
            milesToRefund,
            visitId,
            actorUserId ?? visit.dspId ?? undefined,
            visitMonth,
          );
        }
        await this.visitRepository.update(visitId, {
          mileageSubtracted: false,
        });
      }
      return;
    }

    if (visit.mileageSubtracted) {
      const priorDeduction =
        await this.patientMilesService.hasMileageDeductionForVisit(visitId);
      if (!priorDeduction) {
        await this.visitRepository.update(visitId, {
          mileageSubtracted: false,
        });
      } else {
        const previousAmount =
          previousMileageAmount != null
            ? this.parseMileageAmount(previousMileageAmount)
            : null;
        if (
          previousAmount != null &&
          Math.abs(previousAmount - mileageAmount) > 0.0001
        ) {
          await this.patientMilesService.adjustMileageDeductionDelta(
            visit.clientId,
            previousAmount,
            mileageAmount,
            visitId,
            actorUserId ?? visit.dspId ?? undefined,
            visitMonth,
          );
        }
        return;
      }
    }

    const remainingMiles = await this.patientMilesService.getBalanceForMonth(
      visit.clientId,
      visit.orgId,
      visitMonth,
    );
    if (mileageAmount > remainingMiles) {
      throw new BadRequestException(
        `Cannot submit shift: mileage (${mileageAmount.toFixed(2)}) exceeds available miles (${remainingMiles.toFixed(2)}).`,
      );
    }

    await this.patientMilesService.applyMileageDeduction(
      visit.clientId,
      mileageAmount,
      visitId,
      actorUserId ?? visit.dspId ?? undefined,
      visitMonth,
    );
  }

  /** Re-run billable hours deduction for a completed visit (e.g. after a failed first pass). */
  async reconcileAvailableHoursDeduction(
    visitId: string,
    actorUserId?: string,
  ): Promise<void> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    if (visit.status !== SHIFT_STATUS.COMPLETED) {
      throw new BadRequestException(
        'Only completed shifts can reconcile available hours',
      );
    }
    // Resetting the flag and deducting again inserts a second active row,
    // which the unique index rejects with a 500.
    const activeDeduction =
      await this.patientHoursService.hasClockInDeductionForVisit(visitId);
    if (activeDeduction) {
      if (!visit.hoursSubtracted || visit.hoursReconcileSkipReason) {
        await this.visitRepository.update(visitId, {
          hoursSubtracted: true,
          hoursReconcileSkipReason: null,
        });
      }
      return;
    }
    await this.visitRepository.update(visitId, { hoursSubtracted: false });
    await this.applyBillableHoursDeductionIfEligible(
      visitId,
      SHIFT_STATUS.COMPLETED,
      actorUserId,
    );
  }

  /**
   * HIGH-BUG-06: after a completed shift is re-timed (completed edit or an
   * approved time-card adjustment), post the hours delta. The amount already
   * deducted comes from the net ledger, so the comparison uses net hours; when
   * it differs from the newly computed billable hours, the old deduction
   * (main and per-pool rows) is reversed and the new amount deducted.
   *
   * Returns the delta posted (new minus old), or 0 when nothing changed.
   */
  async rebalanceHoursAfterRetime(
    visitId: string,
    actorUserId?: string,
  ): Promise<number> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit?.clientId || !visit.startedAt || !visit.endedAt) return 0;
    if (
      visit.status !== SHIFT_STATUS.COMPLETED &&
      visit.status !== SHIFT_STATUS.APPROVED
    ) {
      return 0;
    }
    if (visit.isAdminOnly) return 0;
    // A visit that was never deducted is the reconciler's job, not a delta.
    if (!visit.hoursSubtracted) return 0;

    const deducted =
      await this.patientHoursService.getNetDeductionForVisit(visitId);
    const breakIntervals = await this.visitBreakIntervalRepository.find({
      where: { visitId },
    });
    const billable =
      Math.round(this.getBillableDurationHours(visit, breakIntervals) * 100) /
      100;
    const delta = Math.round((billable - deducted) * 100) / 100;
    if (Math.abs(delta) < 0.01) return 0;

    const month = moment(visit.endedAt).utc().format('YYYY-MM');
    const actor = actorUserId ?? visit.dspId ?? undefined;
    if (deducted > 0) {
      await this.patientHoursService.refundClockInDeduction(
        visit.clientId,
        deducted,
        visitId,
        actor,
        month,
      );
    }
    await this.patientHoursService.refundPoolDeductions(
      visit.clientId,
      visitId,
      actor,
      month,
    );
    await this.visitRepository.update(visitId, { hoursSubtracted: false });
    // The shift already happened: the corrected amount is posted even when it
    // takes the balance negative, exactly like Proceed Anyway at clock-out.
    await this.applyBillableHoursDeductionIfEligible(
      visitId,
      SHIFT_STATUS.COMPLETED,
      actorUserId,
      { allowHoursOverflow: true },
    );
    return delta;
  }

  private async lockClientClockInRow(
    manager: EntityManager,
    clientId: string,
  ): Promise<void> {
    const patient = await manager
      .createQueryBuilder(Patient, 'patient')
      .where('patient.id = :clientId', { clientId })
      .setLock('pessimistic_write')
      .getOne();

    if (!patient) {
      throw new NotFoundException('Client not found');
    }
  }

  private async resolveClockInExclusivity(
    manager: EntityManager,
    clientId: string,
    orgId: string,
    requestedStatus: (typeof SHIFT_STATUS)[keyof typeof SHIFT_STATUS],
    excludeVisitId?: string,
  ): Promise<{
    status: (typeof SHIFT_STATUS)[keyof typeof SHIFT_STATUS];
    queuePosition?: number;
  }> {
    if (requestedStatus !== SHIFT_STATUS.RUNNING) {
      return { status: requestedStatus };
    }

    await this.lockClientClockInRow(manager, clientId);

    const activeCount = await this.countActiveVisitsForClient(
      manager,
      clientId,
      orgId,
      excludeVisitId,
    );
    const maxSlots = await this.getMaxConcurrentSlots(manager, clientId);

    if (activeCount >= maxSlots) {
      const pendingCount = await this.countPendingVisitsForClient(
        manager,
        clientId,
      );
      return {
        status: SHIFT_STATUS.PENDING_CLOCKIN,
        queuePosition: pendingCount + 1,
      };
    }

    return { status: SHIFT_STATUS.RUNNING };
  }

  private async resolveScheduledSlotOrderGate(
    manager: EntityManager,
    visit: Visit,
  ): Promise<{ blocked: boolean; queuePosition?: number }> {
    if (!visit.scheduleId || visit.scheduleSlotOrder !== 2) {
      return { blocked: false };
    }

    const primary = await manager.findOne(Visit, {
      where: {
        scheduleId: visit.scheduleId,
        occurrenceDate: visit.occurrenceDate ?? undefined,
        scheduleSlotOrder: 1,
        deletedAt: IsNull(),
      },
    });

    if (
      primary &&
      primary.status === SHIFT_STATUS.RUNNING &&
      !primary.endedAt
    ) {
      return { blocked: false };
    }

    const pendingCount = await this.countPendingVisitsForClient(
      manager,
      visit.clientId,
    );
    return { blocked: true, queuePosition: pendingCount + 1 };
  }

  private async findScheduledPrimaryVisit(
    manager: EntityManager,
    visit: Visit,
  ): Promise<Visit | null> {
    if (!visit.scheduleId || visit.scheduleSlotOrder !== 2) {
      return null;
    }
    return manager.findOne(Visit, {
      where: {
        scheduleId: visit.scheduleId,
        occurrenceDate: visit.occurrenceDate ?? undefined,
        scheduleSlotOrder: 1,
        deletedAt: IsNull(),
      },
    });
  }

  private async promoteScheduledSecondarySlot(
    manager: EntityManager,
    primaryVisit: Visit,
  ): Promise<void> {
    if (!primaryVisit.scheduleId || primaryVisit.scheduleSlotOrder !== 1) {
      return;
    }

    const secondary = await manager.findOne(Visit, {
      where: {
        scheduleId: primaryVisit.scheduleId,
        occurrenceDate: primaryVisit.occurrenceDate ?? undefined,
        scheduleSlotOrder: 2,
        status: SHIFT_STATUS.PENDING_CLOCKIN,
        deletedAt: IsNull(),
      },
    });

    if (!secondary) return;

    const resolved = await this.resolveClockInExclusivity(
      manager,
      secondary.clientId,
      secondary.orgId,
      SHIFT_STATUS.RUNNING,
      secondary.id,
    );

    if (resolved.status !== SHIFT_STATUS.RUNNING) return;

    await manager
      .createQueryBuilder()
      .update(Visit)
      .set({
        status: SHIFT_STATUS.RUNNING,
        activatedAt: new Date(),
        handoffSourceVisitId: primaryVisit.id,
        startedAt: secondary.startedAt ?? new Date(),
      })
      .set({ queuePosition: () => 'NULL' })
      .where('id = :id', { id: secondary.id })
      .execute();

    const promoted = await manager.findOne(Visit, {
      where: { id: secondary.id },
    });
    if (promoted) {
      await this.claimBlackoutExceptionForRunningVisit(manager, promoted);
    }
  }

  /**
   * When a queued/pending visit finally becomes RUNNING, burn any unused
   * approved blackout exception for that DSP + client + active blackout.
   */
  private async claimBlackoutExceptionForRunningVisit(
    manager: EntityManager,
    visit: Visit,
  ): Promise<void> {
    if (!visit.clientId || !visit.dspId) return;

    const matches = await this.blackoutTimeService.findMatchingBlackouts(
      visit.orgId,
      visit.clientId,
      visit.startedAt ?? visit.activatedAt ?? new Date(),
    );
    if (!matches.length) return;

    const exception =
      await this.blackoutTimeService.findUsableApprovedExceptionAmong(
        visit.orgId,
        matches.map((m) => m.id),
        visit.clientId,
        visit.dspId,
      );
    if (!exception) return;

    try {
      await this.blackoutTimeService.consumeException(
        exception,
        visit.id,
        manager,
      );
    } catch {
      // Another concurrent clock-in may have already claimed it; the visit
      // is already RUNNING so we do not fail the promotion.
    }
  }

  private async countActiveVisitsForClient(
    manager: EntityManager,
    clientId: string,
    orgId: string,
    excludeVisitId?: string,
  ): Promise<number> {
    const qb = manager
      .createQueryBuilder(Visit, 'visit')
      .where('visit.clientId = :clientId', { clientId })
      .andWhere('visit.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('visit.endedAt IS NULL')
      .andWhere('visit.deletedAt IS NULL');

    if (excludeVisitId) {
      qb.andWhere('visit.id != :excludeVisitId', { excludeVisitId });
    }

    const activeVisits = await qb.setLock('pessimistic_write').getMany();
    return activeVisits.length;
  }

  private async assertSameDayOpenShiftGate(
    manager: EntityManager,
    clientId: string,
    _orgId: string,
    dspId: string,
    _clockInAt: Date,
    excludeVisitId?: string,
  ): Promise<void> {
    await assertDspClockInAllowed(manager, dspId, clientId, excludeVisitId);
  }

  private async countPendingVisitsForClient(
    manager: EntityManager,
    clientId: string,
  ): Promise<number> {
    return manager
      .createQueryBuilder(Visit, 'visit')
      .where('visit.clientId = :clientId', { clientId })
      .andWhere('visit.status = :status', {
        status: SHIFT_STATUS.PENDING_CLOCKIN,
      })
      .andWhere('visit.deletedAt IS NULL')
      .getCount();
  }

  private async getMaxConcurrentSlots(
    manager: EntityManager,
    clientId: string,
  ): Promise<number> {
    const client = await manager.findOne(Patient, {
      where: { id: clientId },
      select: ['allowTwoToOneCare', 'allowThreeToOneCare'],
    });
    return maxConcurrentSlotsForClient(client);
  }

  private async assignHandoffFromCompletedShift(
    manager: EntityManager,
    completedVisit: Visit,
  ): Promise<void> {
    if (
      completedVisit.status !== SHIFT_STATUS.COMPLETED ||
      !completedVisit.endedAt
    ) {
      return;
    }

    const maxSlots = await this.getMaxConcurrentSlots(
      manager,
      completedVisit.clientId,
    );
    if (maxSlots < 2) return;

    const waitingVisits = await manager
      .createQueryBuilder(Visit, 'visit')
      .where('visit.clientId = :clientId', {
        clientId: completedVisit.clientId,
      })
      .andWhere('visit.status IN (:...statuses)', {
        statuses: [SHIFT_STATUS.RUNNING, SHIFT_STATUS.PENDING_CLOCKIN],
      })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.id != :completedId', { completedId: completedVisit.id })
      .getMany();

    if (!waitingVisits.length) return;

    const completedWithRelations = await manager.findOne(Visit, {
      where: { id: completedVisit.id },
      relations: ['dsp', 'patient'],
    });
    const sourceDspName = completedWithRelations?.dsp
      ? `${completedWithRelations.dsp.firstName || ''} ${completedWithRelations.dsp.lastName || ''}`.trim()
      : 'another DSP';
    const clientName = completedWithRelations?.patient
      ? `${completedWithRelations.patient.firstName || ''} ${completedWithRelations.patient.lastName || ''}`.trim()
      : 'your client';

    for (const waitingVisit of waitingVisits) {
      await manager.update(Visit, waitingVisit.id, {
        handoffSourceVisitId: completedVisit.id,
      });
      waitingVisit.handoffSourceVisitId = completedVisit.id;

      void this.notificationService
        .saveAndEmitNotification(waitingVisit.dspId, {
          event: NotificatinEvent.SHIFT_HANDOFF_AVAILABLE,
          title: 'Shift handoff ready',
          message: `Review handoff notes from ${sourceDspName || 'another DSP'} for ${clientName || 'your client'}.`,
          status: NotificationStatus.UNREAD,
        })
        .catch(() => undefined);
    }
  }

  /**
   * Give every DSP still waiting for this client a position 1..n, first come
   * first served (clock-in attempt time, then creation time). Returns the queue
   * in that order with the positions already applied.
   */
  private async renumberClientQueue(
    manager: EntityManager,
    clientId: string,
  ): Promise<Visit[]> {
    const queued = await manager
      .createQueryBuilder(Visit, 'visit')
      .where('visit.clientId = :clientId', { clientId })
      .andWhere('visit.status = :status', {
        status: SHIFT_STATUS.PENDING_CLOCKIN,
      })
      .andWhere('visit.deletedAt IS NULL')
      .orderBy('visit.startedAt', 'ASC')
      .addOrderBy('visit.createdAt', 'ASC')
      .getMany();

    for (const [index, queuedVisit] of queued.entries()) {
      const position = index + 1;
      if (queuedVisit.queuePosition !== position) {
        await manager.update(Visit, queuedVisit.id, {
          queuePosition: position,
        });
        queuedVisit.queuePosition = position;
      }
    }
    return queued;
  }

  /**
   * Leave Queue: a DSP waiting in PENDING_CLOCKIN gives up their place. The
   * pending shift is cancelled and soft-deleted, so it never produces a time,
   * hours or billing record, and everyone behind moves up one place.
   */
  async leaveQueue(visitId: string, actor: AuthTokenPayload) {
    if (!isUuidSegment(visitId)) {
      throw new NotFoundException('Shift not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id: visitId, deletedAt: IsNull() },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const orgId = actor?.org_id;
    if (!orgId || visit.orgId !== orgId) {
      throw new ForbiddenException('Not authorized for this shift.');
    }
    if (actor.role === Roles.DSP && visit.dspId !== actor.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const actorId = actor.id ?? null;
    // Same client lock as clock-in and promotion, so a DSP cannot leave and be
    // promoted at the same moment.
    const remainingQueued = await this.dataSource.transaction(
      async (manager) => {
        await this.lockClientClockInRow(manager, visit.clientId);
        const stillQueued = await manager.findOne(Visit, {
          where: {
            id: visitId,
            status: SHIFT_STATUS.PENDING_CLOCKIN,
            deletedAt: IsNull(),
          },
        });
        if (!stillQueued) {
          throw new BadRequestException(
            'This shift is no longer waiting in the queue.',
          );
        }

        await manager
          .createQueryBuilder()
          .update(Visit)
          .set({
            status: SHIFT_STATUS.CANCELLED,
            updatedBy: actorId,
            deletedBy: actorId,
            queuePosition: () => 'NULL',
          })
          .where('id = :id', { id: visitId })
          .execute();
        await manager.softDelete(Visit, visitId);

        return this.renumberClientQueue(manager, visit.clientId);
      },
    );

    if (remainingQueued.length > 0) {
      void this.notificationService
        .saveAndEmitBulkNotifications(
          remainingQueued.map((qv) => ({
            userId: qv.dspId,
            event: NotificatinEvent.SHIFT_IS_RUNNING,
            title: 'Queue Position Updated',
            message: `Your position for this client is now #${qv.queuePosition}`,
            status: NotificationStatus.UNREAD,
          })),
        )
        .catch(() => undefined);
    }

    return successResponse(
      { id: visitId, status: SHIFT_STATUS.CANCELLED },
      'You have left the queue',
    );
  }

  /** Fill every free slot for the client, skipping queued DSPs who cannot start yet. */
  private async activateQueuedVisits(
    clientId: string,
    orgId: string,
  ): Promise<Visit[]> {
    const activated: Visit[] = [];
    const skipped = new Set<string>();
    for (let attempt = 0; attempt < 50; attempt++) {
      const result = await this.activateNextInQueue(clientId, orgId, skipped);
      if (result.kind === 'done') break;
      if (result.kind === 'skipped') skipped.add(result.visitId);
      if (result.kind === 'activated') activated.push(result.visit);
    }
    return activated;
  }

  private async activateNextInQueue(
    clientId: string,
    orgId: string,
    skippedVisitIds: Set<string>,
  ): Promise<
    | { kind: 'done' }
    | { kind: 'stale' }
    | { kind: 'skipped'; visitId: string }
    | { kind: 'activated'; visit: Visit }
  > {
    const result = await this.dataSource.transaction(async (manager) => {
      let activeCount = await this.countActiveVisitsForClient(
        manager,
        clientId,
        orgId,
      );
      let maxSlots = await this.getMaxConcurrentSlots(manager, clientId);

      if (activeCount >= maxSlots) {
        return { kind: 'done' as const };
      }

      const queueQuery = manager
        .createQueryBuilder(Visit, 'visit')
        .where('visit.clientId = :clientId', { clientId })
        .andWhere('visit.status = :status', {
          status: SHIFT_STATUS.PENDING_CLOCKIN,
        })
        .andWhere('visit.deletedAt IS NULL')
        .orderBy('visit.startedAt', 'ASC')
        .addOrderBy('visit.createdAt', 'ASC');
      if (skippedVisitIds.size) {
        queueQuery.andWhere('visit.id NOT IN (:...skippedVisitIds)', {
          skippedVisitIds: [...skippedVisitIds],
        });
      }
      const nextInQueue = await queueQuery.getOne();
      if (!nextInQueue) return { kind: 'done' as const };

      // Use the same lock order as direct clock-in: DSP, then client.
      try {
        await assertDspClockInAllowed(
          manager,
          nextInQueue.dspId,
          clientId,
          nextInQueue.id,
        );
      } catch (error) {
        if (
          error instanceof BadRequestException ||
          error instanceof NotFoundException
        ) {
          return { kind: 'skipped' as const, visitId: nextInQueue.id };
        }
        throw error;
      }
      await this.lockClientClockInRow(manager, clientId);
      const stillQueued = await manager.findOne(Visit, {
        where: {
          id: nextInQueue.id,
          status: SHIFT_STATUS.PENDING_CLOCKIN,
          deletedAt: IsNull(),
        },
      });
      if (!stillQueued) return { kind: 'stale' as const };
      activeCount = await this.countActiveVisitsForClient(
        manager,
        clientId,
        orgId,
      );
      maxSlots = await this.getMaxConcurrentSlots(manager, clientId);
      if (activeCount >= maxSlots) return { kind: 'done' as const };

      const activatedAt = new Date();

      await manager
        .createQueryBuilder()
        .update(Visit)
        .set({
          status: SHIFT_STATUS.RUNNING,
          activatedAt,
          queuePosition: () => 'NULL',
        })
        .where('id = :id', { id: nextInQueue.id })
        .execute();

      // Renumber from the real queue order instead of decrementing, so a
      // position never drifts after someone leaves or is removed.
      const remainingQueued = await this.renumberClientQueue(
        manager,
        clientId,
      );

      const activatedVisit = await manager.findOne(Visit, {
        where: { id: nextInQueue.id },
        relations: ['patient'],
      });

      if (activatedVisit?.clientId && activatedVisit.dspId) {
        await this.claimBlackoutExceptionForRunningVisit(
          manager,
          activatedVisit,
        );
        await this.careSessionService.onVisitBecameRunning(
          manager,
          activatedVisit,
          activatedVisit.orgId,
        );
      }

      if (!activatedVisit) return { kind: 'stale' as const };
      return {
        kind: 'activated' as const,
        activatedVisit,
        remainingQueued,
      };
    });

    if (result.kind !== 'activated') {
      return result;
    }

    if (result.remainingQueued.length > 0) {
      void this.notificationService
        .saveAndEmitBulkNotifications(
          result.remainingQueued.map((qv) => ({
            userId: qv.dspId,
            event: NotificatinEvent.SHIFT_IS_RUNNING,
            title: 'Queue Position Updated',
            message: `Your position for this client is now #${qv.queuePosition}`,
            status: NotificationStatus.UNREAD,
          })),
        )
        .catch(() => undefined);
    }

    return { kind: 'activated', visit: result.activatedVisit };
  }

  async createVisit(
    visitData: CreateVisitDto,
    imageObjects: {
      serverPath: string;
      fileName: string;
      originalName: string;
    }[],
  ) {
    // Start a TypeORM transaction
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    let committed = false;

    try {
      // MED-BUG-06: a new visit can never start out approved or rejected.
      if (
        visitData.status === SHIFT_STATUS.APPROVED ||
        visitData.status === SHIFT_STATUS.REJECTED
      ) {
        throw new BadRequestException(
          `Shift status cannot be set to ${visitData.status} here.`,
        );
      }

      // MED-BUG-08: the tenant is the caller's token organization, not a
      // client-supplied organization name (names are not unique). orgName is
      // only a fallback for callers without org_id on the token.
      const tokenOrgId = (visitData as unknown as { org_id?: string }).org_id;
      const organization = await queryRunner.manager.findOne(Organization, {
        where: tokenOrgId ? { id: tokenOrgId } : { name: visitData.orgName },
      });

      if (!organization) {
        throw new NotFoundException('Organization not found');
      }

      const client = await queryRunner.manager.findOne(Patient, {
        where: { id: visitData.clientId },
      });

      if (!client || (client.orgId && client.orgId !== organization.id)) {
        throw new NotFoundException('Client not found');
      }

      // Unity Admin clock-in is Admin Time even if the device omits the flag.
      const isAdminOnly = resolveIsAdminOnly({
        requested: visitData.isAdminOnly,
        client,
      });

      let effectiveStatus: (typeof SHIFT_STATUS)[keyof typeof SHIFT_STATUS] =
        visitData.status;
      let queuePosition: number | undefined;
      let blackoutException: BlackoutExceptionRequest | null = null;

      if (visitData.status === SHIFT_STATUS.RUNNING && visitData.clientId) {
        const clockInStart =
          (this.sanitizeDate(visitData.startedAt) as Date) ?? new Date();
        const scheduledEnd = this.sanitizeDate(
          visitData.scheduledEndAt,
        ) as Date | null;

        blackoutException = await this.blackoutTimeService.assertClockInAllowed(
          {
            orgId: organization.id,
            clientId: visitData.clientId,
            dspId: visitData.id,
            exceptionRequestId: visitData.blackoutExceptionRequestId,
            at: clockInStart,
          },
        );

        await this.assertCareChangeAckForNewClockIn({
          orgId: organization.id,
          clientId: visitData.clientId,
          dspId: visitData.id,
        });

        await this.checkProjectedOverlapAtClockIn(
          visitData.clientId,
          organization.id,
          clockInStart,
          scheduledEnd,
        );

        await this.assertSameDayOpenShiftGate(
          queryRunner.manager,
          visitData.clientId,
          organization.id,
          visitData.id,
          clockInStart,
        );

        const resolved = await this.resolveClockInExclusivity(
          queryRunner.manager,
          visitData.clientId,
          organization.id,
          SHIFT_STATUS.RUNNING,
        );
        effectiveStatus = resolved.status;
        queuePosition = resolved.queuePosition;
      }

      const submittedAt =
        visitData.status === SHIFT_STATUS.COMPLETED
          ? ((this.sanitizeDate(visitData.submittedAt) as Date) ?? new Date())
          : undefined;

      this.assertCompletedVisitNotes(
        visitData as unknown as Record<string, unknown>,
      );
      const createShiftLogs = visitData.shiftLogs
        ? this.parseShiftLogs(visitData.shiftLogs)
        : [];
      const createCaptureExempt =
        this.isTruthyBoolean(visitData.isManualTimeEntry) ||
        this.isTruthyBoolean(visitData.isAdminOnly);
      if (
        visitData.status === SHIFT_STATUS.RUNNING ||
        visitData.status === SHIFT_STATUS.COMPLETED
      ) {
        this.assertShiftCaptureRequirements({
          phase:
            visitData.status === SHIFT_STATUS.RUNNING ? 'clockIn' : 'clockOut',
          latitude: visitData.latitude,
          longitude: visitData.longitude,
          shiftLogs: createShiftLogs,
          notes: visitData.notes,
          exempt: createCaptureExempt,
        });
      }
      if (createShiftLogs.length > 0) {
        this.buildBreakIntervals(
          '00000000-0000-0000-0000-000000000000',
          createShiftLogs,
          visitData.status === SHIFT_STATUS.COMPLETED,
          visitData.endedAt,
        );
      }
      this.assertAdminTimeReasonIfRequired({
        status: visitData.status,
        isAdminOnly,
        adminTimeReason: visitData.adminTimeReason,
        shiftLogs: createShiftLogs,
      });

      const startedAt = this.sanitizeDate(visitData.startedAt) as Date;
      const endedAt = this.sanitizeDate(visitData.endedAt) as Date;
      let createHasTimeOverlap = false;
      if (visitData.clientId && startedAt && endedAt) {
        const { hasOverlap } = await this.checkClientTimeOverlap(
          visitData.clientId,
          organization.id,
          startedAt,
          endedAt,
        );
        createHasTimeOverlap = hasOverlap;
      }

      if (
        effectiveStatus === SHIFT_STATUS.COMPLETED &&
        startedAt &&
        endedAt &&
        !isAdminOnly
      ) {
        await this.assertBillableHoursAvailable({
          clientId: client.id,
          orgId: organization.id,
          startedAt,
          endedAt,
          scheduledStartAt: visitData.scheduledStartAt,
          scheduledEndAt: visitData.scheduledEndAt,
        });
      }

      // Create visit
      const visit = queryRunner.manager.create(Visit, {
        startedAt,
        endedAt,
        hasTimeOverlap: createHasTimeOverlap,
        dspId: visitData.id, // Assuming 'id' here is dspId
        notes: visitData.notes,
        serviceType: visitData.serviceType,
        clientId: client.id,
        ...(submittedAt ? { submittedAt } : {}),
        orgId: organization.id,
        address: visitData.address,
        attestation: visitData.attestation,
        followUp: visitData.followUp,
        followUpNote: visitData.followUpNote,
        clientPresent: visitData.clientPresent,
        clientPresentNote: visitData.clientPresentNote,
        safetyCheck: visitData.safetyCheck,
        safetyCheckNote: visitData.safetyCheckNote,
        medicationReviewed: visitData.medicationReviewed,
        medicationReviewedNote: visitData.medicationReviewedNote,
        medicationSupportProvided: visitData.medicationSupportProvided ?? false,
        carePlanChecklistCompletion:
          visitData.carePlanChecklistCompletion ?? null,
        latitude: visitData.latitude,
        longitude: visitData.longitude,
        filePaths: visitData.filePaths,
        attestationName: visitData.attestationName,
        signature: visitData.signature,
        draft: effectiveStatus === SHIFT_STATUS.DRAFT,
        status: effectiveStatus,
        ...(queuePosition != null ? { queuePosition } : {}),
        // Initialize hoursSubtracted flag
        hoursSubtracted: false,
        mileageSubtracted: false,
        createdBy: visitData.id,
        updatedBy: visitData.id,
        scheduledStartAt: this.sanitizeDate(visitData.scheduledStartAt) as Date,
        scheduledEndAt: this.sanitizeDate(visitData.scheduledEndAt) as Date,
        dateOfService: this.deriveDateOfServiceFromScheduledStart(
          visitData.scheduledStartAt,
        ),
        isManualTimeEntry: Boolean(visitData.isManualTimeEntry),
        isAdminOnly,
        adminTimeReason: visitData.adminTimeReason?.trim() || null,
      });

      await queryRunner.manager.save(Visit, visit);

      if (blackoutException && effectiveStatus === SHIFT_STATUS.RUNNING) {
        await this.blackoutTimeService.consumeException(
          blackoutException,
          visit.id,
          queryRunner.manager,
        );
      }

      // Commit transaction
      await queryRunner.commitTransaction();
      // HIGH-BUG-04: from here on the visit row exists and references the
      // uploaded photos, so a later failure must never delete them.
      committed = true;

      if (effectiveStatus === SHIFT_STATUS.PENDING_CLOCKIN) {
        const clientName =
          `${client.firstName || ''} ${client.lastName || ''}`.trim() ||
          'your client';
        void this.notificationService
          .saveAndEmitNotification(visitData.id, {
            event: NotificatinEvent.SHIFT_IS_RUNNING,
            title: 'Queued for Client',
            message: `You are queued for ${clientName}. Position: #${queuePosition}`,
            status: NotificationStatus.UNREAD,
          })
          .catch(() => undefined);
      }

      if (createHasTimeOverlap) {
        void this.actionItemService
          .createShiftTimeOverlapAlert(
            visit.id,
            organization.id,
            visit.dspId ?? null,
            client.id,
          )
          .catch(() => undefined);
        void this.notifyOverlapToAdminsAndDsp(
          organization.id,
          visit.dspId ?? null,
          client.id,
        ).catch(() => undefined);
      }

      // Fire-and-forget alert evaluations at clock-in — errors are swallowed
      if (
        visit.startedAt &&
        !visit.endedAt &&
        visit.status === SHIFT_STATUS.RUNNING
      ) {
        visit.patient = client;
        void Promise.all([
          this.actionItemService
            .evaluateGeoFenceAlert(visit)
            .catch(() => undefined),
          this.actionItemService
            .evaluateRepeatedClockInGeofenceSuggestion(visit)
            .catch(() => undefined),
          this.actionItemService
            .evaluateStartDeviationAlert(visit)
            .catch(() => undefined),
        ]);

        void this.dataSource
          .transaction(async (txManager) => {
            await this.careSessionService.onVisitBecameRunning(
              txManager,
              visit,
              organization.id,
            );
          })
          .catch((err) => this.logger.error('Care session open failed', err));

        if (visit.clientId && visit.dspId) {
          const visitMonth = moment(visit.startedAt).utc().format('YYYY-MM');
          void this.triggerRemainingHoursAlertsIfEligible(
            {
              id: visit.id,
              clientId: visit.clientId,
              orgId: organization.id,
              dspId: visit.dspId,
            },
            visitMonth,
          );
        }
      }

      if (visitData.shiftLogs) {
        const parsedShiftLogs = this.parseShiftLogs(visitData.shiftLogs);
        if (parsedShiftLogs.length > 0) {
          const shiftLogs = this.normalizeShiftLogs(visit.id, parsedShiftLogs);
          await this.visitTrackingLogRepository.save(shiftLogs);
          await this.replaceBreakIntervals(
            visit.id,
            parsedShiftLogs,
            effectiveStatus === SHIFT_STATUS.COMPLETED,
            visit.endedAt,
          );
        }
      }

      // HIGH-BUG-04: the visit is committed, so a deduction failure here must
      // not fail the request (the device would retry and the catch below used
      // to delete the committed visit's photos). Record it for the hours
      // reconciler instead, exactly as an offline clock-out does.
      let completionWarning: string | null = null;
      try {
        await this.applyBillableHoursDeductionIfEligible(
          visit.id,
          effectiveStatus,
          visitData.id,
        );
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        completionWarning = reason;
        this.logger.error(
          `Hours deduction failed after creating visit ${visit.id}`,
          err,
        );
        await this.visitRepository
          .update(visit.id, { hoursReconcileSkipReason: reason.slice(0, 500) })
          .catch(() => undefined);
      }

      try {
        await this.applyMileageDeductionIfEligible(
          visit.id,
          effectiveStatus,
          visitData.id,
        );
      } catch (err) {
        completionWarning =
          completionWarning ??
          (err instanceof Error ? err.message : String(err));
        this.logger.error(
          `Mileage deduction failed after creating visit ${visit.id}`,
          err,
        );
      }

      await this.activityLogger.success(ACTIVITY_LOGS.CREATE_VISIT, {
        actorUserId: visitData.id,
        orgId: organization.id,
        resource: 'Visit',
        description: `Visit created for client ${client.firstName || ''} ${client.lastName || ''}`,
      });

      if (
        effectiveStatus === SHIFT_STATUS.COMPLETED &&
        Boolean(visitData.isManualTimeEntry)
      ) {
        void this.actionItemService
          .createShiftFormSubmissionAlert(visit.id)
          .catch((err) =>
            this.logger.error(
              `Failed to create shift form submission alert for visit ${visit.id}`,
              err,
            ),
          );
      }

      void this.workflowEngine
        .evaluateEventTriggers(
          organization.id,
          TargetObject.VISIT,
          TriggerType.CREATION,
          {
            visit,
          },
        )
        .catch((err) =>
          console.error('[WorkflowEngine] visit creation triggers failed', err),
        );

      this.triggerAiGenerationIfEligible(
        visit.id,
        organization.id,
        effectiveStatus,
        '',
        visitData.id,
      );
      // Emit explicit SHIFT.STARTED business event when shift starts running
      if (
        effectiveStatus === SHIFT_STATUS.RUNNING &&
        visit.startedAt &&
        !visit.endedAt
      ) {
        void this.workflowEngine
          .evaluateEventTriggers(
            organization.id,
            TargetObject.SHIFT,
            TriggerType.STARTED,
            {
              visit,
              payload: {
                visitId: visit.id,
                dspId: visit.dspId,
                clientId: visit.clientId,
                startedAt: visit.startedAt,
                endedAt: null,
              },
            },
          )
          .catch((err) =>
            console.error('[WorkflowEngine] shift started trigger failed', err),
          );
      }

      return successResponse(
        {
          id: visit.id,
          imageObjects,
          status: effectiveStatus,
          queuePosition,
          ...(completionWarning ? { completionWarning } : {}),
        },
        effectiveStatus === SHIFT_STATUS.PENDING_CLOCKIN
          ? 'You have been placed in the queue for this client'
          : 'Visit created successfully',
      );
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      // HIGH-BUG-04: only a create that never committed owns its uploads. Once
      // the row is committed the photos belong to a live visit and stay.
      if (!committed) {
        if (visitData?.filePaths?.length) {
          await Promise.all(
            visitData.filePaths.map((stored) =>
              this.mediaUpload.deleteStoredPath(stored).catch(() => undefined),
            ),
          );
        } else if (visitData?.path) {
          await fs.promises.unlink(visitData.path).catch(() => undefined);
        }
      }
      // Preserve structured gate rejections (e.g. blackout) so the client can act on them.
      if (error instanceof HttpException) {
        throw error;
      }
      throw new BadRequestException('Error creating visit');
    } finally {
      await queryRunner.release();
    }
  }

  async getUserVisitStatistics(userId: string, timeZone: string) {
    try {
      const { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd } =
        await this.getDateRanges(timeZone);

      const qb = this.visitRepository.createQueryBuilder('visits');

      const [today, thisWeek, thisMonth, totalVisits, totalCompleted] =
        await Promise.all([
          // Today
          qb
            .clone()
            .where(`visits.caregiver_id = :userId`, { userId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :todayStart AND visits.started_at < :todayEnd',
              { todayStart, todayEnd },
            )
            .getCount(),

          // This week (ISO week)
          qb
            .clone()
            .where(`visits.caregiver_id = :userId`, { userId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :weekStart AND visits.started_at < :weekEnd',
              { weekStart, weekEnd },
            )
            .getCount(),

          // This month
          qb
            .clone()
            .where(`visits.caregiver_id = :userId`, { userId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :monthStart AND visits.started_at < :monthEnd',
              { monthStart, monthEnd },
            )
            .getCount(),

          // Total visits (all-time, excluding drafts and queued items)
          qb
            .clone()
            .where(`visits.caregiver_id = :userId`, { userId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .getCount(),

          // Total completed visits (all-time). APPROVED visits were completed
          // first, so they still count — otherwise the total drops on approval.
          qb
            .clone()
            .where(`visits.caregiver_id = :userId`, { userId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status IN (:...completedStatuses)', {
              completedStatuses: COMPLETED_VISIT_STATUSES,
            })
            .getCount(),
        ]);

      const statistics = {
        today,
        thisWeek,
        thisMonth,
        totalVisits,
        totalCompleted,
      };

      return successResponse(
        statistics,
        'Visit statistics fetched successfully',
      );
    } catch {
      throw new BadRequestException('Error getting user visit statistics');
    }
  }

  async getOrgVisitStatistics(orgId: string, timeZone: string) {
    try {
      const { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd } =
        await this.getDateRanges(timeZone);

      const qb = this.visitRepository.createQueryBuilder('visits');

      const [today, thisWeek, thisMonth, totalVisits, totalCompleted] =
        await Promise.all([
          // Today
          qb
            .clone()
            .where(`visits.org_id = :orgId`, { orgId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :todayStart AND visits.started_at < :todayEnd',
              { todayStart, todayEnd },
            )
            .getCount(),

          // This week (ISO week)
          qb
            .clone()
            .where(`visits.org_id = :orgId`, { orgId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :weekStart AND visits.started_at < :weekEnd',
              { weekStart, weekEnd },
            )
            .getCount(),

          // This month
          qb
            .clone()
            .where(`visits.org_id = :orgId`, { orgId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .andWhere(
              'visits.started_at >= :monthStart AND visits.started_at < :monthEnd',
              { monthStart, monthEnd },
            )
            .getCount(),

          // Total visits (all-time, excluding drafts and queued items)
          qb
            .clone()
            .where(`visits.org_id = :orgId`, { orgId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status != :pendingStatus', {
              pendingStatus: SHIFT_STATUS.PENDING_CLOCKIN,
            })
            .getCount(),

          // Total completed visits (all-time), including approved ones.
          qb
            .clone()
            .where(`visits.org_id = :orgId`, { orgId })
            .andWhere(`visits.draft = :draft`, { draft: false })
            .andWhere('visits.status IN (:...completedStatuses)', {
              completedStatuses: COMPLETED_VISIT_STATUSES,
            })
            .getCount(),
        ]);

      const statistics = {
        today,
        thisWeek,
        thisMonth,
        totalVisits,
        totalCompleted,
      };

      return successResponse(
        statistics,
        'Organization visit statistics fetched successfully',
      );
    } catch {
      throw new BadRequestException(
        'Error getting organization visit statistics',
      );
    }
  }

  private async getDateRanges(timeZone: string): Promise<{
    todayStart: Date;
    todayEnd: Date;
    weekStart: Date;
    weekEnd: Date;
    monthStart: Date;
    monthEnd: Date;
  }> {
    const query = `
      SELECT
        (DATE_TRUNC('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1) AT TIME ZONE 'UTC' as "todayStart",
        ((DATE_TRUNC('day', NOW() AT TIME ZONE $1) + INTERVAL '1 day') AT TIME ZONE $1) AT TIME ZONE 'UTC' as "todayEnd",
        (DATE_TRUNC('week', NOW() AT TIME ZONE $1) AT TIME ZONE $1) AT TIME ZONE 'UTC' as "weekStart",
        ((DATE_TRUNC('week', NOW() AT TIME ZONE $1) + INTERVAL '1 week') AT TIME ZONE $1) AT TIME ZONE 'UTC' as "weekEnd",
        (DATE_TRUNC('month', NOW() AT TIME ZONE $1) AT TIME ZONE $1) AT TIME ZONE 'UTC' as "monthStart",
        ((DATE_TRUNC('month', NOW() AT TIME ZONE $1) + INTERVAL '1 month') AT TIME ZONE $1) AT TIME ZONE 'UTC' as "monthEnd"
    `;
    const result = await this.dataSource.query<
      [
        {
          todayStart: string;
          todayEnd: string;
          weekStart: string;
          weekEnd: string;
          monthStart: string;
          monthEnd: string;
        },
      ]
    >(query, [timeZone]);
    // Ensure the returned fields are Date objects
    return {
      todayStart: new Date(result[0].todayStart),
      todayEnd: new Date(result[0].todayEnd),
      weekStart: new Date(result[0].weekStart),
      weekEnd: new Date(result[0].weekEnd),
      monthStart: new Date(result[0].monthStart),
      monthEnd: new Date(result[0].monthEnd),
    };
  }

  async getMyActiveVisit(userInfo: AuthTokenPayload) {
    const userId = userInfo.id;
    if (!userId) return null;

    const visit = await this.visitRepository.findOne({
      where: {
        dspId: userId,
        status: SHIFT_STATUS.RUNNING,
        endedAt: IsNull(),
        deletedAt: IsNull(),
      },
      order: { startedAt: 'DESC' },
      select: [
        'id',
        'status',
        'startedAt',
        'clientId',
        'scheduledStartAt',
        'scheduledEndAt',
      ],
    });

    return visit ?? null;
  }

  /**
   * MED-BUG-13: a DSP's own visits, one page at a time (newest first). This
   * used to return every visit the DSP ever had, each with all of its
   * tracking logs, so the payload grew without bound. Tracking logs are now
   * only attached to in-progress visits (the app restores a running shift
   * from them); finished visits get them from `GET /visit/:id`.
   */
  async getAllVisits(
    id: string,
    columns?: string[],
    params?: {
      page?: unknown;
      limit?: unknown;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const defaultColumns = [
      'id',
      'serviceType',
      'status',
      'notes',
      'clientPresentNote',
      'medicationReviewedNote',
      'followUpNote',
      'safetyCheckNote',
      'createdAt',
      'updatedAt',
    ];
    const columnsToSelect = Array.from(
      new Set([...defaultColumns, ...withoutRelationColumns(columns)]),
    ).filter((column) => this.isVisitColumn(column));
    const pageRequest = resolveHistoryPage(
      params,
      DSP_VISIT_LIST_DEFAULT_LIMIT,
    );

    const queryBuilder = this.visitRepository
      .createQueryBuilder('visit')
      .select(columnsToSelect.map((column) => `visit.${column}`))
      .leftJoin('visit.patient', 'patient')
      .addSelect([
        'patient.id',
        'patient.firstName',
        'patient.lastName',
        'patient.address',
        'patient.createdAt',
      ])
      .where('visit.dspId = :dspId', { dspId: id });

    this.applyServiceDateWindow(queryBuilder, params);

    const [rows, total] = await queryBuilder
      .orderBy('visit.createdAt', 'DESC')
      .addOrderBy('visit.id', 'DESC')
      .skip(pageRequest.skip)
      .take(pageRequest.limit)
      .getManyAndCount();

    const withRelations = await this.attachHistoryRelations(rows, {
      trackingLogsFor: (visit) => needsTrackingLogs(visit.status),
    });

    return successResponse(
      {
        data: await Promise.all(
          withRelations.map(async (visit) =>
            this.transformVisit(
              this.sanitizeVisitForRole(visit, { role: Roles.DSP }),
            ),
          ),
        ),
        ...buildHistoryPageMeta(total, pageRequest, rows.length),
      },
      'Visit fetch successfully',
    );
  }

  /** MED-BUG-13: one client's shift history, paged (newest first). */
  async getClientVisitHistory(
    clientId: string,
    user: AuthTokenPayload,
    columns?: string[],
    params?: { page?: unknown; limit?: unknown },
  ) {
    const { role, id } = user;

    const defaultColumns = [
      'id',
      'serviceType',
      'status',
      'notes',
      'clientPresentNote',
      'medicationReviewedNote',
      'followUpNote',
      'safetyCheckNote',
      'createdAt',
      'updatedAt',
    ];
    const columnsToSelect = Array.from(
      new Set([...defaultColumns, ...withoutRelationColumns(columns)]),
    ).filter((column) => this.isVisitColumn(column));
    const pageRequest = resolveHistoryPage(params, VISIT_HISTORY_DEFAULT_LIMIT);

    const [data, total] = await this.visitRepository.findAndCount({
      where: {
        clientId: clientId,
        ...(role === Roles.DSP && { dspId: id }),
      },
      order: {
        createdAt: 'DESC',
        id: 'DESC',
      },
      relations: {
        patient: true,
        dsp: true,
      },
      select: {
        ...columnsToSelect.reduce((acc, key) => ({ ...acc, [key]: true }), {}),
        patient: {
          id: true,
          firstName: true,
          lastName: true,
          address: true,
          createdAt: true,
        },
        dsp: {
          id: true,
          firstName: true,
          lastName: true,
          role: true,
        },
      },
      skip: pageRequest.skip,
      take: pageRequest.limit,
    });

    const withRelations = await this.attachHistoryRelations(data, {
      trackingLogsFor: () => false,
    });

    return successResponse(
      {
        rows: await Promise.all(
          withRelations.map(async (visit) =>
            this.transformVisit(this.sanitizeVisitForRole(visit, user)),
          ),
        ),
        ...buildHistoryPageMeta(total, pageRequest, data.length),
      },
      'Visit fetch successfully',
    );
  }

  /**
   * MED-BUG-13: loads break intervals (and, where asked, tracking logs) for a
   * page of visits in two flat queries instead of joining them into the page
   * query, where every log and break multiplied the rows.
   */
  private async attachHistoryRelations(
    visits: Visit[],
    options: { trackingLogsFor: (visit: Visit) => boolean },
  ): Promise<Visit[]> {
    if (visits.length === 0) return visits;
    const visitIds = visits.map((visit) => visit.id);
    const logVisitIds = visits
      .filter((visit) => options.trackingLogsFor(visit))
      .map((visit) => visit.id);

    const [breaks, logs] = await Promise.all([
      this.visitBreakIntervalRepository.find({
        where: { visitId: In(visitIds) },
        order: { startedAt: 'ASC' },
      }),
      logVisitIds.length
        ? this.visitTrackingLogRepository.find({
            where: { shiftId: In(logVisitIds) },
            order: { timestamp: 'ASC' },
          })
        : Promise.resolve([] as VisitTrackingLog[]),
    ]);

    const breaksByVisit = new Map<string, VisitBreakInterval[]>();
    for (const interval of breaks) {
      const list = breaksByVisit.get(interval.visitId) ?? [];
      list.push(interval);
      breaksByVisit.set(interval.visitId, list);
    }
    const logsByVisit = new Map<string, VisitTrackingLog[]>();
    for (const log of logs) {
      const list = logsByVisit.get(log.shiftId) ?? [];
      list.push(log);
      logsByVisit.set(log.shiftId, list);
    }

    const logVisitIdSet = new Set(logVisitIds);
    for (const visit of visits) {
      visit.breakIntervals = breaksByVisit.get(visit.id) ?? [];
      if (logVisitIdSet.has(visit.id)) {
        visit.shiftLogHistory = logsByVisit.get(visit.id) ?? [];
      }
    }
    return visits;
  }

  /**
   * True when `name` is a mapped Visit column. Query-builder selects of an
   * unknown name reach SQL verbatim, so client-sent `columns[]` are checked.
   */
  private isVisitColumn(name: string): boolean {
    const metadata = this.visitRepository.metadata as
      | { findColumnWithPropertyName?: (n: string) => unknown }
      | undefined;
    if (typeof metadata?.findColumnWithPropertyName !== 'function') {
      return true;
    }
    return !!metadata.findColumnWithPropertyName(name);
  }

  /** Optional date-of-service window, same expression as the admin list. */
  private applyServiceDateWindow(
    queryBuilder: SelectQueryBuilder<Visit>,
    params?: { startDate?: string; endDate?: string },
  ): void {
    if (!params?.startDate && !params?.endDate) return;
    const startDateTime = params.startDate
      ? moment(params.startDate).startOf('day')
      : undefined;
    const endDateTime = params.endDate
      ? moment(params.endDate).endOf('day')
      : undefined;
    if (startDateTime && !startDateTime.isValid()) {
      throw new BadRequestException('Invalid startDate');
    }
    if (endDateTime && !endDateTime.isValid()) {
      throw new BadRequestException('Invalid endDate');
    }
    if (startDateTime) {
      queryBuilder.andWhere(`${VISIT_SERVICE_DATE_SQL} >= :historyStartDate`, {
        historyStartDate: startDateTime.toDate(),
      });
    }
    if (endDateTime) {
      queryBuilder.andWhere(`${VISIT_SERVICE_DATE_SQL} <= :historyEndDate`, {
        historyEndDate: endDateTime.toDate(),
      });
    }
  }

  async getAllVisitsByOrganization(
    orgId: string,
    params: CommonPaginationOptionType & {
      startDate?: string;
      endDate?: string;
      status?: string;
    },
    dspIds?: string[] | string,
    clientIds?: string[] | string,
    columns?: string[],
    statuses?: string[] | string,
    classifications?: string[] | string,
  ) {
    const { limit = 10, page = 1, search = '' } = params;
    const sortColumn = resolveListSortColumn(
      params.sortColumn,
      VISIT_LIST_SORT_COLUMNS,
      'createdAt',
    );
    const normalizedSortOrder = resolveListSortOrder(params.sortOrder, 'DESC');

    const skip = (page - 1) * limit;

    const defaultColumns = [
      'id',
      'serviceType',
      'status',
      'draft',
      'documentationStatus',
      'startedAt',
      'endedAt',
      'address',
      'notes',
      'clientPresentNote',
      'medicationReviewedNote',
      'followUpNote',
      'safetyCheckNote',
      'createdAt',
      'updatedAt',
    ];
    const columnsToSelect = Array.from(
      new Set([...defaultColumns, ...(columns ? columns : [])]),
    );
    // Using QueryBuilder for search with OR condition
    const queryBuilder = this.visitRepository
      .createQueryBuilder('visit')
      .select(columnsToSelect.map((column) => `visit.${column}`))
      .leftJoin('visit.patient', 'patient')
      .addSelect([
        'patient.id',
        'patient.firstName',
        'patient.lastName',
        'patient.address',
      ])
      .leftJoin('visit.dsp', 'dspUser')
      .addSelect(['dspUser.id', 'dspUser.firstName', 'dspUser.lastName'])
      .leftJoinAndSelect('visit.shiftLogHistory', 'visit_log_history')
      .leftJoinAndSelect('visit.breakIntervals', 'break_intervals')
      .where('visit.orgId = :orgId', { orgId });

    const includeFormSubmissions =
      params.includeFormSubmissions === true ||
      params.includeFormSubmissions === 'true';
    if (!includeFormSubmissions) {
      queryBuilder.andWhere(
        '(visit.isManualTimeEntry = false OR visit.status != :formSubmissionPendingStatus)',
        { formSubmissionPendingStatus: SHIFT_STATUS.COMPLETED },
      );
    }

    // Search filter (OR condition)
    if (search) {
      queryBuilder.andWhere(
        '(visit.serviceType ILIKE :search OR visit.notes ILIKE :search OR patient.first_name ILIKE :search OR patient.last_name ILIKE :search OR patient.address ILIKE :search OR dspUser.first_name ILIKE :search OR dspUser.last_name ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    // Apply dynamic filters
    if (dspIds) {
      queryBuilder.andWhere('visit.dspId IN (:...dspIds)', {
        dspIds: Array.isArray(dspIds) ? dspIds : [dspIds],
      });
    }
    if (clientIds) {
      queryBuilder.andWhere('visit.clientId IN (:...clientIds)', {
        clientIds: Array.isArray(clientIds) ? clientIds : [clientIds],
      });
    }

    if (params.status) {
      queryBuilder.andWhere('visit.status = :visitStatusFilter', {
        visitStatusFilter: params.status,
      });
    } else if (statuses?.length) {
      const statusList = Array.isArray(statuses) ? statuses : [statuses];
      queryBuilder.andWhere('visit.status IN (:...visitStatusList)', {
        visitStatusList: statusList,
      });
    }

    const classificationFilter =
      classifications ??
      (params as { classification?: string | string[] }).classification ??
      (params as { 'classification[]'?: string | string[] })[
        'classification[]'
      ];
    if (classificationFilter) {
      const classificationList = Array.isArray(classificationFilter)
        ? classificationFilter
        : [classificationFilter];
      if (classificationList.length) {
        queryBuilder.andWhere(
          'visit.eXPRESServiceClassification IN (:...classificationList)',
          { classificationList },
        );
      }
    }

    // Apply date filters on shift service window (matches admin shift start/date-of-service UI).
    if (params.startDate || params.endDate) {
      const startDateTime = params.startDate
        ? moment(params.startDate).startOf('day').toDate()
        : undefined;
      const endDateTime = params.endDate
        ? moment(params.endDate).endOf('day').toDate()
        : undefined;
      const shiftServiceDateSql = VISIT_SERVICE_DATE_SQL;

      if (startDateTime && endDateTime) {
        queryBuilder.andWhere(
          `${shiftServiceDateSql} BETWEEN :startDate AND :endDate`,
          {
            startDate: startDateTime,
            endDate: endDateTime,
          },
        );
      } else if (startDateTime) {
        queryBuilder.andWhere(`${shiftServiceDateSql} >= :startDate`, {
          startDate: startDateTime,
        });
      } else if (endDateTime) {
        queryBuilder.andWhere(`${shiftServiceDateSql} <= :endDate`, {
          endDate: endDateTime,
        });
      }
    }

    // Sorting
    if (sortColumn && normalizedSortOrder) {
      if (sortColumn === 'dsp' || sortColumn === 'caregiver') {
        queryBuilder
          .orderBy('dspUser.firstName', normalizedSortOrder)
          .addOrderBy('dspUser.lastName', normalizedSortOrder);
      } else if (sortColumn === 'patient' || sortColumn === 'client') {
        queryBuilder
          .orderBy('patient.firstName', normalizedSortOrder)
          .addOrderBy('patient.lastName', normalizedSortOrder);
      } else if (sortColumn === 'totalHours') {
        queryBuilder.orderBy(
          '(EXTRACT(EPOCH FROM (visit.endedAt - visit.startedAt)))',
          normalizedSortOrder,
          'NULLS LAST',
        );
      } else {
        queryBuilder.orderBy(`visit.${sortColumn}`, normalizedSortOrder);
      }
    } else {
      queryBuilder.orderBy('visit.createdAt', 'DESC');
    }

    // Pagination
    if (params.all === true || params.all === 'true') {
      const [rows, total] = await queryBuilder.getManyAndCount();
      const annotated = await this.attachDerivedServiceClassification(
        await this.attachHadTwoToOneCare(
          await Promise.all(
            rows.map(async (visit) =>
              this.attachBreakSummary(await this.transformVisit(visit)),
            ),
          ),
        ),
      );
      return successResponse(
        {
          rows: annotated,
          total,
          page,
          limit: total,
          hasMore: false,
        },
        'Visit fetch successfully',
      );
    }

    const [rows, total] = await queryBuilder
      .skip(skip)
      .take(limit)
      .getManyAndCount();

    const transformedRows = await this.attachDerivedServiceClassification(
      await this.attachHadTwoToOneCare(
        await Promise.all(
          rows.map(async (visit) =>
            this.attachBreakSummary(await this.transformVisit(visit)),
          ),
        ),
      ),
    );

    return successResponse(
      {
        rows: transformedRows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Visit fetch successfully',
    );
  }

  async getVisitStatistics(
    orgId: string,
    params: CommonPaginationOptionType & {
      startDate?: string;
      endDate?: string;
    },
    dspIds?: string[] | string,
    clientIds?: string[] | string,
  ) {
    const queryBuilder = this.visitRepository
      .createQueryBuilder('visit')
      .select([
        'COUNT(visit.id) as "totalShifts"',
        'COUNT(DISTINCT visit.dspId) as "uniqueDsps"',
        'COUNT(DISTINCT visit.clientId) as "uniqueClients"',
        // MED-BUG-12: subtract every break type (lunch, break, Admin), each
        // clamped to the shift, and never more than the shift itself.
        `SUM(EXTRACT(EPOCH FROM (visit.endedAt - visit.startedAt)) - ${VISIT_STATS_BREAK_SECONDS_SQL}) as "totalSeconds"`,
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.startedAt IS NOT NULL')
      .andWhere('visit.endedAt IS NOT NULL')
      .andWhere('visit.endedAt > visit.startedAt')
      .andWhere('visit.draft = :statsDraft', { statsDraft: false })
      // MED-BUG-12: cancelled (including the 48-hour auto-cancel, whose endedAt
      // is the cron time, not worked time), draft and queued visits are not
      // worked shifts.
      .andWhere('visit.status NOT IN (:...statsExcludedStatuses)', {
        statsExcludedStatuses: VISIT_STATS_EXCLUDED_STATUSES,
      });

    if (dspIds) {
      queryBuilder.andWhere('visit.dspId IN (:...dspIds)', {
        dspIds: Array.isArray(dspIds) ? dspIds : [dspIds],
      });
    }

    if (clientIds) {
      queryBuilder.andWhere('visit.clientId IN (:...clientIds)', {
        clientIds: Array.isArray(clientIds) ? clientIds : [clientIds],
      });
    }

    if (params.startDate || params.endDate) {
      const startDateTime = params.startDate
        ? moment(params.startDate).startOf('day').toDate()
        : undefined;
      const endDateTime = params.endDate
        ? moment(params.endDate).endOf('day').toDate()
        : undefined;
      // MED-BUG-12: same date-of-service expression as the visit list.
      const shiftServiceDateSql = VISIT_SERVICE_DATE_SQL;

      if (startDateTime && endDateTime) {
        queryBuilder.andWhere(
          `${shiftServiceDateSql} BETWEEN :startDate AND :endDate`,
          {
            startDate: startDateTime,
            endDate: endDateTime,
          },
        );
      } else if (startDateTime) {
        queryBuilder.andWhere(`${shiftServiceDateSql} >= :startDate`, {
          startDate: startDateTime,
        });
      } else if (endDateTime) {
        queryBuilder.andWhere(`${shiftServiceDateSql} <= :endDate`, {
          endDate: endDateTime,
        });
      }
    }

    const result = await queryBuilder.getRawOne<{
      totalShifts?: string | null;
      uniqueDsps?: string | null;
      uniqueClients?: string | null;
      totalSeconds?: string | null;
    }>();

    const totalSeconds = parseInt(result?.totalSeconds ?? '0', 10);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const totalHours = `${hours}h ${minutes.toString().padStart(2, '0')}m`;

    return successResponse(
      {
        totalShifts: parseInt(result?.totalShifts ?? '0', 10),
        totalHours,
        uniqueDsps: parseInt(result?.uniqueDsps ?? '0', 10),
        uniqueClients: parseInt(result?.uniqueClients ?? '0', 10),
      },
      'Statistics fetched successfully',
    );
  }

  async getQueueForClient(clientId: string, orgId: string) {
    const queuedVisits = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .where('visit.clientId = :clientId', { clientId })
      .andWhere('visit.orgId = :orgId', { orgId })
      .andWhere('visit.status = :status', {
        status: SHIFT_STATUS.PENDING_CLOCKIN,
      })
      .andWhere('visit.deletedAt IS NULL')
      .orderBy('visit.startedAt', 'ASC')
      .addOrderBy('visit.createdAt', 'ASC')
      .getMany();

    const activeVisits = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .where('visit.clientId = :clientId', { clientId })
      .andWhere('visit.orgId = :orgId', { orgId })
      .andWhere('visit.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('visit.endedAt IS NULL')
      .andWhere('visit.deletedAt IS NULL')
      .getMany();

    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: [
        'firstName',
        'lastName',
        'allowTwoToOneCare',
        'allowThreeToOneCare',
      ],
    });

    return successResponse(
      {
        clientId,
        clientName: patient
          ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim()
          : '',
        queue: queuedVisits.map((v, i) => ({
          visitId: v.id,
          dspId: v.dspId,
          dspName: v.dsp ? `${v.dsp.firstName} ${v.dsp.lastName}` : '',
          startedAt: v.startedAt,
          waitingSince: v.startedAt ?? v.createdAt,
          queuePosition: i + 1,
        })),
        activeVisits: activeVisits.map((v) => ({
          visitId: v.id,
          dspId: v.dspId,
          dspName: v.dsp ? `${v.dsp.firstName} ${v.dsp.lastName}`.trim() : '',
        })),
        activeCount: activeVisits.length,
        maxSlots: maxConcurrentSlotsForClient(patient),
      },
      'Queue retrieved',
    );
  }

  async getPendingHoursReport(
    orgId: string,
    startDate: string,
    endDate: string,
  ) {
    const startDateTime = moment(startDate).startOf('day').toDate();
    const endDateTime = moment(endDate).endOf('day').toDate();

    const activatedVisits = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .leftJoinAndSelect('visit.patient', 'patient')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.activatedAt IS NOT NULL')
      .andWhere('visit.startedAt >= :startDate', { startDate: startDateTime })
      .andWhere('visit.startedAt <= :endDate', { endDate: endDateTime })
      .andWhere('visit.deletedAt IS NULL')
      .getMany();

    const currentlyQueuedVisits = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .leftJoinAndSelect('visit.patient', 'patient')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.status = :status', {
        status: SHIFT_STATUS.PENDING_CLOCKIN,
      })
      .andWhere('visit.startedAt >= :startDate', { startDate: startDateTime })
      .andWhere('visit.startedAt <= :endDate', { endDate: endDateTime })
      .andWhere('visit.deletedAt IS NULL')
      .getMany();

    const visits = [...activatedVisits, ...currentlyQueuedVisits];

    const dspMap = new Map<
      string,
      {
        dspId: string;
        dspName: string;
        totalPendingMinutes: number;
        queueEvents: number;
        clientMap: Map<
          string,
          {
            clientId: string;
            clientName: string;
            pendingMinutes: number;
            events: number;
          }
        >;
      }
    >();

    const now = new Date();
    for (const visit of visits) {
      const endTime = visit.activatedAt
        ? new Date(visit.activatedAt).getTime()
        : now.getTime();
      const pendingMs = endTime - new Date(visit.startedAt).getTime();
      const pendingMinutes = Math.round(pendingMs / 60000);

      if (!dspMap.has(visit.dspId)) {
        dspMap.set(visit.dspId, {
          dspId: visit.dspId,
          dspName: visit.dsp
            ? `${visit.dsp.firstName} ${visit.dsp.lastName}`
            : '',
          totalPendingMinutes: 0,
          queueEvents: 0,
          clientMap: new Map(),
        });
      }

      const dspEntry = dspMap.get(visit.dspId)!;
      dspEntry.totalPendingMinutes += pendingMinutes;
      dspEntry.queueEvents += 1;

      const clientId = visit.clientId;
      if (!dspEntry.clientMap.has(clientId)) {
        dspEntry.clientMap.set(clientId, {
          clientId,
          clientName: visit.patient
            ? `${visit.patient.firstName} ${visit.patient.lastName}`
            : '',
          pendingMinutes: 0,
          events: 0,
        });
      }
      const clientEntry = dspEntry.clientMap.get(clientId)!;
      clientEntry.pendingMinutes += pendingMinutes;
      clientEntry.events += 1;
    }

    const dspBreakdown = Array.from(dspMap.values()).map((d) => ({
      dspId: d.dspId,
      dspName: d.dspName,
      totalPendingMinutes: d.totalPendingMinutes,
      queueEvents: d.queueEvents,
      avgWaitMinutes:
        d.queueEvents > 0
          ? Math.round(d.totalPendingMinutes / d.queueEvents)
          : 0,
      clientBreakdown: Array.from(d.clientMap.values()),
    }));

    const totalPendingMinutes = dspBreakdown.reduce(
      (sum, d) => sum + d.totalPendingMinutes,
      0,
    );
    const totalQueueEvents = dspBreakdown.reduce(
      (sum, d) => sum + d.queueEvents,
      0,
    );

    return successResponse(
      {
        totalPendingHours: +(totalPendingMinutes / 60).toFixed(2),
        dspsAffected: dspBreakdown.length,
        totalQueueEvents,
        dspBreakdown,
      },
      'Pending hours report generated',
    );
  }

  async getBillingReport(
    orgId: string,
    params: CommonPaginationOptionType & {
      startDate?: string;
      endDate?: string;
    },
    dspIds?: string[] | string,
    clientIds?: string[] | string,
  ) {
    const {
      page = 1,
      limit = 10,
      sortColumn = 'startedAt',
      sortOrder = 'DESC',
      all,
    } = params;
    const normalizedSortOrder = sortOrder.toUpperCase() as 'ASC' | 'DESC';
    const skip = (page - 1) * limit;

    const queryBuilder = this.visitRepository
      .createQueryBuilder('visit')
      .leftJoin('visit.patient', 'patient')
      .leftJoin('visit.dsp', 'dsp')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.status = :status', { status: SHIFT_STATUS.APPROVED })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.startedAt IS NOT NULL')
      .andWhere('visit.endedAt IS NOT NULL');

    if (dspIds) {
      queryBuilder.andWhere('visit.dspId IN (:...dspIds)', {
        dspIds: Array.isArray(dspIds) ? dspIds : [dspIds],
      });
    }

    if (clientIds) {
      queryBuilder.andWhere('visit.clientId IN (:...clientIds)', {
        clientIds: Array.isArray(clientIds) ? clientIds : [clientIds],
      });
    }

    if (params.startDate || params.endDate) {
      const startDateTime = params.startDate
        ? moment(params.startDate).startOf('day').toDate()
        : undefined;
      const endDateTime = params.endDate
        ? moment(params.endDate).endOf('day').toDate()
        : undefined;

      if (startDateTime && endDateTime) {
        queryBuilder.andWhere(
          'visit.startedAt BETWEEN :startDate AND :endDate',
          {
            startDate: startDateTime,
            endDate: endDateTime,
          },
        );
      } else if (startDateTime) {
        queryBuilder.andWhere('visit.startedAt >= :startDate', {
          startDate: startDateTime,
        });
      } else if (endDateTime) {
        queryBuilder.andWhere('visit.startedAt <= :endDate', {
          endDate: endDateTime,
        });
      }
    }

    if (sortColumn === 'dspName') {
      queryBuilder
        .orderBy('dsp.firstName', normalizedSortOrder)
        .addOrderBy('dsp.lastName', normalizedSortOrder);
    } else if (sortColumn === 'clientName') {
      queryBuilder
        .orderBy('patient.firstName', normalizedSortOrder)
        .addOrderBy('patient.lastName', normalizedSortOrder);
    } else if (sortColumn === 'clockInTime') {
      queryBuilder.orderBy('visit.startedAt', normalizedSortOrder);
    } else if (sortColumn === 'clockOutTime') {
      queryBuilder.orderBy('visit.endedAt', normalizedSortOrder);
    } else {
      queryBuilder.orderBy('visit.startedAt', normalizedSortOrder);
    }

    const [pagedVisits, total] =
      all === true || all === 'true'
        ? await queryBuilder.getManyAndCount()
        : await queryBuilder.skip(skip).take(limit).getManyAndCount();

    const visitIds = pagedVisits.map((visit) => visit.id);
    const details = visitIds.length
      ? await this.visitRepository.find({
          where: { id: In(visitIds) },
          relations: ['patient', 'dsp', 'shiftLogHistory', 'breakIntervals'],
        })
      : [];
    const detailMap = new Map(details.map((visit) => [visit.id, visit]));
    const exportHistoryMap = await this.getVisitExportHistoryMap(visitIds);
    const pendingClockoutChangeIds =
      await this.getPendingClockoutChangeVisitIds(visitIds);

    const rows = visitIds
      .map((id) => detailMap.get(id))
      .filter((visit): visit is Visit => Boolean(visit))
      .map((visit) =>
        this.mapVisitToBillingReportRow(
          visit,
          exportHistoryMap,
          getBillingReadinessIssues(visit, {
            requireApproved: true,
            hasPendingClockoutChange: pendingClockoutChangeIds.has(visit.id),
          }),
        ),
      );

    return successResponse(
      {
        rows,
        total,
        page,
        limit: all === true || all === 'true' ? total : limit,
        hasMore:
          all === true || all === 'true' ? false : skip + rows.length < total,
      },
      'Billing report fetched successfully',
    );
  }

  async exportBillingTimesheets(
    orgId: string,
    actorUserId: string | undefined,
    visitIds: string[],
    filters?: Record<string, unknown>,
    options?: { excludeFlagged?: boolean },
  ) {
    if (!visitIds || visitIds.length === 0) {
      throw new BadRequestException('Select at least one timesheet to export.');
    }

    const uniqueVisitIds = Array.from(new Set(visitIds));
    const visits = await this.visitRepository.find({
      where: { id: In(uniqueVisitIds), orgId },
      relations: ['patient', 'dsp', 'shiftLogHistory', 'breakIntervals'],
    });

    if (visits.length !== uniqueVisitIds.length) {
      throw new BadRequestException(
        'One or more selected timesheets were not found.',
      );
    }

    const exportHistoryMap =
      await this.getVisitExportHistoryMap(uniqueVisitIds);

    // Same shared readiness rule as approval and the Ready to Bill report, so
    // the badge, the approval gate and the export always agree.
    const visitMap = new Map(visits.map((visit) => [visit.id, visit]));
    const orderedVisits = uniqueVisitIds
      .map((id) => visitMap.get(id))
      .filter((visit): visit is Visit => Boolean(visit));

    const flagged: FlaggedTimesheet[] = [];
    const validVisits: Visit[] = [];
    const pendingClockoutChangeIds =
      await this.getPendingClockoutChangeVisitIds(uniqueVisitIds);
    for (const visit of orderedVisits) {
      const issues = getBillingReadinessIssues(visit, {
        requireApproved: true,
        hasPendingClockoutChange: pendingClockoutChangeIds.has(visit.id),
      });
      if (issues.length > 0) {
        flagged.push(buildFlaggedTimesheet(visit, issues));
      } else {
        validVisits.push(visit);
      }
    }

    if (flagged.length > 0 && !options?.excludeFlagged) {
      throw new UnprocessableEntityException({
        code: BILLING_NOT_READY_CODE,
        message: buildBillingNotReadyMessage(flagged, orderedVisits.length),
        flagged,
        validCount: validVisits.length,
        flaggedCount: flagged.length,
      });
    }

    if (validVisits.length === 0) {
      throw new UnprocessableEntityException({
        code: BILLING_NOT_READY_CODE,
        message: `None of the selected timesheets are ready to bill. ${buildBillingNotReadyMessage(flagged, orderedVisits.length)}`,
        flagged,
        validCount: 0,
        flaggedCount: flagged.length,
      });
    }

    const validVisitIds = validVisits.map((visit) => visit.id);
    const record = await this.createBillingExportRecord(
      orgId,
      actorUserId,
      validVisitIds,
      filters,
    );

    const rows = validVisits.map((visit) =>
      this.mapVisitToBillingReportRow(visit, exportHistoryMap, []),
    );

    const previouslyExportedRows = rows.filter((row) => row.previouslyExported);

    return successResponse(
      {
        exportId: record.exportId,
        exportedAt: record.exportedAt,
        rowCount: record.rowCount,
        rows,
        previouslyExportedRows,
        excludedCount: flagged.length,
        excluded: flagged,
      },
      flagged.length > 0
        ? `Billing export prepared successfully. ${flagged.length} flagged timesheet(s) were excluded.`
        : 'Billing export prepared successfully',
    );
  }

  async approveVisit(
    id: string,
    orgId: string,
    classification: eXPRESServiceClassification | undefined,
    actorUserId?: string,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id, orgId },
      relations: ['shiftLogHistory'],
    });

    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    this.assertBillingActorIsNotVisitDsp(visit, actorUserId);

    if (visit.status === SHIFT_STATUS.APPROVED) {
      if (
        classification != null &&
        visit.eXPRESServiceClassification !== classification
      ) {
        await this.visitRepository.update(visit.id, {
          eXPRESServiceClassification: classification,
          updatedBy: actorUserId,
        });
      }
      return successResponse(
        {
          id: visit.id,
          status: visit.status,
          eXPRESServiceClassification:
            classification ?? visit.eXPRESServiceClassification,
        },
        'Shift is already approved',
      );
    }

    if (visit.status !== SHIFT_STATUS.COMPLETED) {
      throw new BadRequestException(
        'Only completed shifts can be approved for billing.',
      );
    }

    const readinessIssues = await this.getVisitBillingReadinessIssues(visit);
    if (readinessIssues.length > 0) {
      throw new BadRequestException({
        code: BILLING_NOT_READY_CODE,
        message: `Shift is not ready for billing approval. ${describeBillingReadinessIssues(readinessIssues)}`,
        readinessIssues,
      });
    }

    if (visit.startedAt && visit.endedAt) {
      const { hasOverlap } = await this.checkClientTimeOverlap(
        visit.clientId,
        orgId,
        visit.startedAt,
        visit.endedAt,
        visit.id,
      );
      if (hasOverlap) {
        throw new BadRequestException(
          'Cannot approve shift — the time range overlaps with existing shifts for this client.',
        );
      }
    }

    await this.visitRepository.update(visit.id, {
      status: SHIFT_STATUS.APPROVED,
      draft: false,
      ...(classification != null
        ? { eXPRESServiceClassification: classification }
        : {}),
      updatedBy: actorUserId,
      aiReviewEscalatedAt: null,
    });

    await this.actionItemService.resolveIncompleteShiftEscalations(
      visit.id,
      undefined,
      actorUserId,
    );

    await this.actionItemService.resolveShiftDocumentationIncompleteAlerts(
      visit.id,
    );
    await this.actionItemService.resolveShiftFormSubmissionAlerts(visit.id);
    await this.actionItemService.resolveLongShiftClockOutAlerts(visit.id);
    await this.actionItemService.resolveClockOutReminderAlerts(visit.id);

    return successResponse(
      {
        id: visit.id,
        status: SHIFT_STATUS.APPROVED,
        eXPRESServiceClassification:
          classification ?? visit.eXPRESServiceClassification,
      },
      'Shift approved successfully',
    );
  }

  /**
   * MED-BUG-06: approved shifts are locked against edits. Reopening is an
   * explicit admin action that moves the shift back to COMPLETED (it must be
   * approved, and so re-exported, again) and is recorded in the activity log.
   */
  async reopenApprovedVisit(id: string, orgId: string, actorUserId?: string) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }
    const visit = await this.visitRepository.findOne({ where: { id, orgId } });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    if (visit.status !== SHIFT_STATUS.APPROVED) {
      throw new BadRequestException('Only approved shifts can be reopened.');
    }
    await this.visitRepository.update(visit.id, {
      status: SHIFT_STATUS.COMPLETED,
      updatedBy: actorUserId,
    });
    await this.activityLogger
      .success(ACTIVITY_LOGS.REOPEN_VISIT, {
        ...(actorUserId ? { actorUserId } : {}),
        orgId,
        resource: 'Visit',
        description: `Approved shift ${visit.id} reopened for editing`,
      })
      .catch(() => undefined);
    return successResponse(
      { id: visit.id, status: SHIFT_STATUS.COMPLETED },
      'Shift reopened',
    );
  }

  async rejectVisit(
    id: string,
    orgId: string,
    reason: string,
    actorUserId?: string,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }

    const trimmedReason = reason?.trim();
    if (!trimmedReason) {
      throw new BadRequestException('Rejection reason is required.');
    }

    const visit = await this.visitRepository.findOne({
      where: { id, orgId },
      relations: ['shiftLogHistory'],
    });

    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    this.assertBillingActorIsNotVisitDsp(visit, actorUserId);

    if (visit.status === SHIFT_STATUS.REJECTED) {
      return successResponse(
        {
          id: visit.id,
          status: visit.status,
          rejectionReason: visit.rejectionReason,
        },
        'Shift is already rejected',
      );
    }

    if (visit.status === SHIFT_STATUS.APPROVED) {
      throw new BadRequestException(
        'Approved shifts cannot be rejected. Re-open billing review first.',
      );
    }

    if (visit.status !== SHIFT_STATUS.COMPLETED) {
      throw new BadRequestException(
        'Only completed shifts can be rejected for billing.',
      );
    }

    const rejectedAt = new Date();
    await this.visitRepository.update(visit.id, {
      status: SHIFT_STATUS.REJECTED,
      draft: false,
      rejectedAt,
      rejectedBy: actorUserId ?? null,
      rejectionReason: trimmedReason,
      updatedBy: actorUserId,
    });

    await this.actionItemService.resolveIncompleteShiftEscalations(
      visit.id,
      undefined,
      actorUserId,
    );

    await this.actionItemService.resolveShiftDocumentationIncompleteAlerts(
      visit.id,
    );
    await this.actionItemService.resolveShiftFormSubmissionAlerts(visit.id);
    await this.actionItemService.resolveLongShiftClockOutAlerts(visit.id);
    await this.actionItemService.resolveClockOutReminderAlerts(visit.id);

    return successResponse(
      {
        id: visit.id,
        status: SHIFT_STATUS.REJECTED,
        rejectedAt,
        rejectionReason: trimmedReason,
      },
      'Shift rejected successfully',
    );
  }

  async approveMileageClaim(
    id: string,
    orgId: string,
    classification: eXPRESMileageClassification,
    actorUserId?: string,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    this.assertBillingActorIsNotVisitDsp(visit, actorUserId);
    if (!visit.mileageAmount || Number(visit.mileageAmount) <= 0) {
      throw new BadRequestException('This shift has no mileage claim.');
    }
    if (visit.mileageReviewStatus === MileageReviewStatus.APPROVED) {
      if (visit.eXPRESMileageClassification !== classification) {
        await this.visitRepository.update(id, {
          eXPRESMileageClassification: classification,
          updatedBy: actorUserId,
        });
      }
      return successResponse(
        {
          id,
          mileageReviewStatus: MileageReviewStatus.APPROVED,
          eXPRESMileageClassification: classification,
        },
        'Mileage claim is already approved',
      );
    }
    if (visit.mileageReviewStatus !== MileageReviewStatus.PENDING) {
      throw new BadRequestException('Mileage claim is not pending review.');
    }

    await this.visitRepository.update(id, {
      mileageReviewStatus: MileageReviewStatus.APPROVED,
      mileageReviewedBy: actorUserId ?? null,
      mileageReviewedAt: new Date(),
      mileageRejectionReason: null,
      eXPRESMileageClassification: classification,
      updatedBy: actorUserId,
    });

    await this.actionItemService.resolveMileageClaimAlert(
      id,
      ActionItemStatus.APPROVED,
      actorUserId ?? null,
    );

    return successResponse(
      {
        id,
        mileageReviewStatus: MileageReviewStatus.APPROVED,
        eXPRESMileageClassification: classification,
      },
      'Mileage claim approved',
    );
  }

  async rejectMileageClaim(
    id: string,
    orgId: string,
    rejectionReason: string,
    actorUserId?: string,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }

    const trimmedReason = rejectionReason?.trim();
    if (!trimmedReason) {
      throw new BadRequestException('Rejection reason is required.');
    }

    const visit = await this.visitRepository.findOne({
      where: { id, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    this.assertBillingActorIsNotVisitDsp(visit, actorUserId);
    if (!visit.mileageAmount || Number(visit.mileageAmount) <= 0) {
      throw new BadRequestException('This shift has no mileage claim.');
    }
    if (visit.mileageReviewStatus !== MileageReviewStatus.PENDING) {
      throw new BadRequestException('Mileage claim is not pending review.');
    }

    await this.visitRepository.update(id, {
      mileageReviewStatus: MileageReviewStatus.REJECTED,
      mileageReviewedBy: actorUserId ?? null,
      mileageReviewedAt: new Date(),
      mileageRejectionReason: trimmedReason,
      updatedBy: actorUserId,
    });

    if (visit.mileageSubtracted) {
      const milesToRefund =
        await this.patientMilesService.getNetDeductionForVisit(id);
      if (milesToRefund > 0) {
        await this.patientMilesService.refundMileageDeduction(
          visit.clientId,
          milesToRefund,
          id,
          actorUserId,
          visit.endedAt
            ? moment(visit.endedAt).utc().format('YYYY-MM')
            : undefined,
        );
      }
      await this.visitRepository.update(id, { mileageSubtracted: false });
    }

    await this.actionItemService.resolveMileageClaimAlert(
      id,
      ActionItemStatus.REJECTED,
      actorUserId ?? null,
    );

    return successResponse(
      { id, mileageReviewStatus: MileageReviewStatus.REJECTED },
      'Mileage claim rejected',
    );
  }

  async createBillingExportRecord(
    orgId: string,
    actorUserId: string | undefined,
    visitIds: string[],
    filters?: Record<string, unknown>,
  ) {
    if (visitIds.length === 0) {
      throw new BadRequestException('No timesheets selected for export.');
    }

    const uniqueVisitIds = Array.from(new Set(visitIds));
    const exportedAt = new Date();
    const visits = await this.visitRepository.find({
      where: { id: In(uniqueVisitIds), orgId },
      select: ['id', 'clientId', 'startedAt', 'endedAt', 'status'],
    });

    if (visits.length !== uniqueVisitIds.length) {
      throw new BadRequestException(
        'One or more selected timesheets were not found.',
      );
    }

    for (const visit of visits) {
      if (visit.status !== SHIFT_STATUS.APPROVED) {
        throw new BadRequestException(
          'This timesheet is not approved, so it cannot be exported.',
        );
      }
      if (!visit.startedAt || !visit.endedAt) {
        throw new BadRequestException(
          'Selected timesheets must have both clock in and clock out times.',
        );
      }
      const { hasOverlap } = await this.checkClientTimeOverlap(
        visit.clientId,
        orgId,
        visit.startedAt,
        visit.endedAt,
        visit.id,
      );
      if (hasOverlap) {
        throw new BadRequestException(
          'Cannot approve shift — the time range overlaps with existing shifts for this client.',
        );
      }
    }

    const exportRecord = await this.dataSource.transaction(async (manager) => {
      const header = manager.create(BillingExport, {
        orgId,
        exportedBy: actorUserId ?? null,
        exportedAt,
        filtersJson: filters ?? null,
        rowCount: uniqueVisitIds.length,
      });
      const savedHeader = await manager.save(BillingExport, header);

      const items = uniqueVisitIds.map((visitId) =>
        manager.create(BillingExportItem, {
          billingExportId: savedHeader.id,
          visitId,
          exportedAt,
        }),
      );
      await manager.save(BillingExportItem, items);
      return savedHeader;
    });

    return {
      exportId: exportRecord.id,
      exportedAt,
      rowCount: uniqueVisitIds.length,
    };
  }

  async getVisitExportHistoryMap(visitIds: string[]) {
    if (visitIds.length === 0) {
      return new Map<string, Date[]>();
    }

    const rows = await this.billingExportItemRepository.find({
      where: { visitId: In(visitIds) },
      select: ['visitId', 'exportedAt'],
      order: { exportedAt: 'DESC' },
    });

    const historyMap = new Map<string, Date[]>();
    rows.forEach((row) => {
      const existing = historyMap.get(row.visitId) ?? [];
      existing.push(row.exportedAt);
      historyMap.set(row.visitId, existing);
    });

    return historyMap;
  }

  /**
   * Offline sync upload. Each visit is saved in its own transaction so one
   * rejected row does not block the rest; the response has one result per row.
   */
  async upsertManyVisits(
    visitData: (CreateVisitDto | UpdateVisitDto)[],
    user: AuthTokenPayload,
  ): Promise<BulkVisitSyncResult[]> {
    if (!visitData.length) return [];
    const dspId = user.id;

    const organization = await this.orgRepository.findOne({
      where: { name: visitData[0].orgName },
    });
    if (!organization) {
      throw new NotFoundException(
        `Organization "${visitData[0].orgName}" not found`,
      );
    }

    const results: BulkVisitSyncResult[] = [];
    const persisted: SyncedVisitPair[] = [];

    for (const visit of visitData) {
      const clientVisitId = normalizeClientVisitId(visit.clientVisitId) ?? null;
      const tempId = visit.tempId ?? null;
      try {
        const row = await this.dataSource.transaction((manager) =>
          this.upsertOneSyncedVisit(
            manager,
            visit,
            organization,
            dspId,
            clientVisitId,
          ),
        );
        if (row.persisted) {
          await this.replaceSyncedShiftLogs(visit, row.visit);
          persisted.push({
            source: visit,
            visit: row.visit,
            previousStatus: row.previousStatus,
          });
        }
        results.push(
          this.savedSyncResult(
            row.visit,
            tempId,
            clientVisitId,
            row.deduplicated,
          ),
        );
      } catch (error) {
        const raced =
          clientVisitId && dspId && isClientVisitIdConflict(error)
            ? await this.visitRepository.findOne({
                where: { dspId, clientVisitId },
                withDeleted: true,
              })
            : null;
        if (raced) {
          results.push(
            this.savedSyncResult(raced, tempId, clientVisitId, true),
          );
          continue;
        }

        const failure = describeSyncFailure(error);
        const rawId = visit.id != null ? String(visit.id) : undefined;
        results.push({
          outcome:
            failure.kind === SyncRejectionKind.REJECTED ? 'rejected' : 'failed',
          id: isUuidSegment(rawId) ? rawId : null,
          tempId,
          clientVisitId,
          status: visit.status ?? null,
          queuePosition: null,
          httpStatus: failure.httpStatus,
          code: failure.code,
          reason: clientFacingReason(failure),
        });
        await this.recordSyncRejection({
          visit,
          orgId: organization.id,
          dspId,
          clientVisitId,
          failure,
          error,
        });
      }
    }

    // The bulk client sets no request timeout, so awaiting this stays inside
    // the request. Ten completed rows are a handful of indexed writes each.
    const completionWarnings =
      (await this.runBulkVisitSideEffects(persisted, organization.id)) ??
      new Map<string, string>();
    for (const result of results) {
      const warning = result.id ? completionWarnings.get(result.id) : undefined;
      if (warning) result.warning = warning;
    }
    await this.logBulkSyncActivity(results, user);
    return results;
  }

  private async upsertOneSyncedVisit(
    manager: EntityManager,
    visit: CreateVisitDto | UpdateVisitDto,
    organization: Organization,
    dspId: string | undefined,
    clientVisitId: string | null,
  ): Promise<{
    visit: Visit;
    persisted: boolean;
    deduplicated: boolean;
    /** Status before this upsert, so a re-sync does not re-run completion. */
    previousStatus: string | null;
  }> {
    const client = await manager.findOne(Patient, {
      where: {
        id: visit.clientId,
        orgId: organization.id,
      },
    });

    if (!client) {
      throw new NotFoundException(`Client "${visit.clientId}" not found`);
    }

    const { filePaths: oldFilePaths } = visit;
    // form will sent only path in string so we have to check and convert it to the array.
    const filePaths = oldFilePaths
      ? Array.isArray(oldFilePaths)
        ? oldFilePaths
        : [oldFilePaths]
      : [];

    this.assertCompletedVisitNotes(visit as unknown as Record<string, unknown>);
    const upsertShiftLogs = visit.shiftLogs
      ? this.parseShiftLogs(visit.shiftLogs)
      : [];
    if (upsertShiftLogs.length > 0) {
      this.buildBreakIntervals(
        visit.id ? String(visit.id) : '00000000-0000-0000-0000-000000000000',
        upsertShiftLogs,
        visit.status === SHIFT_STATUS.COMPLETED,
        visit.endedAt,
      );
    }
    this.assertAdminTimeReasonIfRequired({
      status: visit.status,
      isAdminOnly: resolveIsAdminOnly({
        requested: this.isTruthyBoolean(visit.isAdminOnly),
        client,
      }),
      adminTimeReason: visit.adminTimeReason,
      shiftLogs: upsertShiftLogs,
    });

    let effectiveStatus: (typeof SHIFT_STATUS)[keyof typeof SHIFT_STATUS] =
      visit.status || SHIFT_STATUS.DRAFT;
    let queuePosition: number | undefined;
    let blackoutException: BlackoutExceptionRequest | null = null;

    const rawVisitId = visit.id != null ? String(visit.id) : undefined;
    let visitId = isUuidSegment(rawVisitId) ? rawVisitId : undefined;

    let existingVisit = visitId
      ? await manager.findOne(Visit, { where: { id: visitId } })
      : null;

    let deduplicated = false;
    if (!existingVisit && clientVisitId && dspId) {
      const prior = await manager.findOne(Visit, {
        where: { dspId, clientVisitId },
        withDeleted: true,
      });
      if (prior?.deletedAt) {
        return {
          visit: prior,
          persisted: false,
          deduplicated: true,
          previousStatus: prior.status ?? null,
        };
      }
      if (prior) {
        existingVisit = prior;
        visitId = prior.id;
        deduplicated = true;
      }
    }

    // HIGH-BUG-05: the online edit path rejects approved and locked shifts, but
    // the offline path did not, so a queued edit could silently rewrite a shift
    // already billed. Both throw BadRequestException, which describeSyncFailure
    // already turns into outcome "rejected" plus a sync_rejections row, so the
    // device is told rather than left retrying.
    if (existingVisit?.status === SHIFT_STATUS.APPROVED) {
      throw new BadRequestException(
        'This shift has been approved for billing and can no longer be edited.',
      );
    }
    if (
      existingVisit?.status === SHIFT_STATUS.COMPLETED &&
      isCompletedShiftLocked(
        existingVisit.submittedAt ?? existingVisit.endedAt,
        organization.completedShiftsLockValue,
        organization.completedShiftsLockUnit,
      )
    ) {
      // A lost response retried past the lock window is the same shift, not an
      // edit. Saving it again would reject work the server already accepted.
      if (this.completedRetryIsUnchanged(existingVisit, visit)) {
        return {
          visit: existingVisit,
          persisted: false,
          deduplicated: true,
          previousStatus: existingVisit.status ?? null,
        };
      }
      throw new BadRequestException(
        'This completed shift is locked and can no longer be edited.',
      );
    }

    const previousStatus = existingVisit?.status ?? null;

    const isNewClockIn =
      visit.status === SHIFT_STATUS.RUNNING &&
      visit.clientId &&
      (!existingVisit ||
        (existingVisit.status !== SHIFT_STATUS.RUNNING &&
          existingVisit.status !== SHIFT_STATUS.PENDING_CLOCKIN));

    const syncCaptureExempt =
      this.isTruthyBoolean(
        visit.isManualTimeEntry ?? existingVisit?.isManualTimeEntry,
      ) ||
      this.isTruthyBoolean(visit.isAdminOnly ?? existingVisit?.isAdminOnly);
    if (isNewClockIn) {
      this.assertShiftCaptureRequirements({
        phase: 'clockIn',
        latitude: visit.latitude,
        longitude: visit.longitude,
        existingLatitude: existingVisit?.latitude,
        existingLongitude: existingVisit?.longitude,
        shiftLogs: upsertShiftLogs,
        exempt: syncCaptureExempt,
      });
    }
    if (
      visit.status === SHIFT_STATUS.COMPLETED &&
      existingVisit?.status !== SHIFT_STATUS.COMPLETED
    ) {
      this.assertShiftCaptureRequirements({
        phase: 'clockOut',
        latitude: visit.latitude,
        longitude: visit.longitude,
        existingLatitude: existingVisit?.latitude,
        existingLongitude: existingVisit?.longitude,
        shiftLogs: upsertShiftLogs,
        notes: visit.notes,
        exempt: syncCaptureExempt,
      });
    }

    if (isNewClockIn && visit.clientId) {
      const clockInStart =
        (this.sanitizeDate(visit.startedAt) as Date) ?? new Date();
      const scheduledEnd = this.sanitizeDate(
        visit.scheduledEndAt,
      ) as Date | null;

      const clientId = visit.clientId;
      const clockInDspId =
        dspId ?? existingVisit?.dspId ?? (visit as { dspId?: string }).dspId;
      if (!clockInDspId) {
        throw new BadRequestException('DSP id is required to clock in.');
      }

      blackoutException = await this.blackoutTimeService.assertClockInAllowed({
        orgId: organization.id,
        clientId,
        dspId: clockInDspId,
        exceptionRequestId: visit.blackoutExceptionRequestId,
        at: clockInStart,
      });

      await this.assertCareChangeAckForNewClockIn({
        orgId: organization.id,
        clientId,
        dspId: clockInDspId,
      });

      await this.checkProjectedOverlapAtClockIn(
        visit.clientId,
        organization.id,
        clockInStart,
        scheduledEnd,
        visitId,
      );

      await this.assertSameDayOpenShiftGate(
        manager,
        clientId,
        organization.id,
        clockInDspId,
        clockInStart,
        visitId,
      );

      const resolved = await this.resolveClockInExclusivity(
        manager,
        clientId,
        organization.id,
        SHIFT_STATUS.RUNNING,
        visitId,
      );
      effectiveStatus = resolved.status;
      queuePosition = resolved.queuePosition;
    }

    let startedAt = this.sanitizeDate(visit.startedAt) as Date;
    const endedAt = this.sanitizeDate(visit.endedAt) as Date;
    let scheduledStartAt = this.sanitizeDate(visit.scheduledStartAt) as Date;
    let scheduledEndAt = this.sanitizeDate(visit.scheduledEndAt) as Date;

    if (
      existingVisit?.startedAt &&
      (existingVisit.status === SHIFT_STATUS.RUNNING ||
        existingVisit.status === SHIFT_STATUS.PENDING_CLOCKIN)
    ) {
      startedAt = existingVisit.startedAt;
      scheduledStartAt = existingVisit.scheduledStartAt ?? scheduledStartAt;
      scheduledEndAt = existingVisit.scheduledEndAt ?? scheduledEndAt;
    }

    let hasTimeOverlap = false;
    if (visit.clientId && startedAt && endedAt) {
      const { hasOverlap } = await this.checkClientTimeOverlap(
        visit.clientId,
        organization.id,
        startedAt,
        endedAt,
        visitId,
      );
      hasTimeOverlap = hasOverlap;
    }

    // MED-BUG-28: clock-in GPS lives on visit.latitude/longitude. A sync that
    // completes the shift carries clock-out coordinates (also recorded on the
    // END tracking log), so keep the stored start coordinates once set.
    const startGeo = this.preserveClockInGeo(existingVisit, {
      latitude: visit.latitude,
      longitude: visit.longitude,
      gpsAccuracy: visit.gpsAccuracy,
    });

    const visitEntity = manager.create(Visit, {
      ...(visitId ? { id: visitId } : {}),
      ...(visit.tempId && { tempId: Number(visit.tempId) }),
      clientVisitId: existingVisit?.clientVisitId ?? clientVisitId,
      dspId,
      notes: visit.notes,
      serviceType: visit.serviceType,
      clientId: client.id,
      startedAt,
      endedAt,
      hasTimeOverlap,
      submittedAt: this.sanitizeDate(visit.submittedAt) as Date,
      orgId: organization.id,
      address: visit.address,
      attestation: visit.attestation,
      followUp: visit.followUp,
      followUpNote: visit.followUpNote,
      clientPresent: visit.clientPresent,
      clientPresentNote: visit.clientPresentNote,
      safetyCheck: visit.safetyCheck,
      safetyCheckNote: visit.safetyCheckNote,
      medicationReviewed: visit.medicationReviewed,
      medicationReviewedNote: visit.medicationReviewedNote,
      latitude: startGeo.latitude,
      longitude: startGeo.longitude,
      gpsAccuracy: startGeo.gpsAccuracy,
      filePaths: filePaths,
      attestationName: visit.attestationName,
      signature: visit.signature,
      draft: effectiveStatus === SHIFT_STATUS.DRAFT,
      status: effectiveStatus,
      ...(queuePosition != null ? { queuePosition } : {}),
      scheduledStartAt,
      scheduledEndAt,
      dateOfService:
        this.deriveDateOfServiceFromScheduledStart(scheduledStartAt),
      isManualTimeEntry: this.isTruthyBoolean(
        visit.isManualTimeEntry ?? existingVisit?.isManualTimeEntry,
      ),
      isAdminOnly: resolveIsAdminOnly({
        requested: this.isTruthyBoolean(
          visit.isAdminOnly ?? existingVisit?.isAdminOnly,
        ),
        client,
      }),
      adminTimeReason:
        typeof visit.adminTimeReason === 'string'
          ? visit.adminTimeReason.trim() || null
          : (existingVisit?.adminTimeReason ?? null),
    });

    const savedVisit = await manager.save(Visit, visitEntity);

    if (isNewClockIn && effectiveStatus === SHIFT_STATUS.RUNNING) {
      await this.careSessionService.onVisitBecameRunning(
        manager,
        savedVisit,
        organization.id,
      );
    }

    if (blackoutException && effectiveStatus === SHIFT_STATUS.RUNNING) {
      await this.blackoutTimeService.consumeException(
        blackoutException,
        visitEntity.id,
        manager,
      );
    }

    return { visit: savedVisit, persisted: true, deduplicated, previousStatus };
  }

  private async replaceSyncedShiftLogs(
    sourceVisit: CreateVisitDto | UpdateVisitDto,
    savedVisit: Visit,
  ): Promise<void> {
    if (!sourceVisit?.shiftLogs || !savedVisit?.id) return;
    const parsedShiftLogs = this.parseShiftLogs(sourceVisit.shiftLogs);
    const logs = this.normalizeShiftLogs(savedVisit.id, parsedShiftLogs);
    if (logs.length > 0) {
      await this.visitTrackingLogRepository.delete({
        shiftId: savedVisit.id,
      });
      await this.visitTrackingLogRepository.save(logs);
    }
    await this.replaceBreakIntervals(
      savedVisit.id,
      parsedShiftLogs,
      sourceVisit.status === SHIFT_STATUS.COMPLETED,
      savedVisit.endedAt,
    );
  }

  private savedSyncResult(
    visit: Visit,
    tempId: number | string | null,
    clientVisitId: string | null,
    deduplicated: boolean,
  ): BulkVisitSyncResult {
    return {
      outcome: 'saved',
      id: visit.id,
      tempId,
      clientVisitId: visit.clientVisitId ?? clientVisitId,
      status: visit.status,
      queuePosition: visit.queuePosition ?? null,
      ...(deduplicated ? { deduplicated: true } : {}),
    };
  }

  private async recordSyncRejection(params: {
    visit: CreateVisitDto | UpdateVisitDto;
    orgId: string;
    dspId: string | undefined;
    clientVisitId: string | null;
    failure: SyncFailure;
    error: unknown;
  }): Promise<void> {
    const { visit, orgId, dspId, clientVisitId, failure, error } = params;
    const rawId = visit.id != null ? String(visit.id) : undefined;
    const tempId = Number(visit.tempId);
    const startedAt = this.sanitizeDate(visit.startedAt) as Date | null;
    const endedAt = this.sanitizeDate(visit.endedAt) as Date | null;
    const entry = {
      orgId,
      dspId: dspId ?? null,
      clientId: isUuidSegment(visit.clientId) ? visit.clientId : null,
      visitId: isUuidSegment(rawId) ? rawId : null,
      clientVisitId,
      tempId: Number.isInteger(tempId) ? tempId : null,
      visitStatus: visit.status ? String(visit.status).slice(0, 30) : null,
      startedAt: startedAt ?? null,
      endedAt: endedAt ?? null,
      kind: failure.kind,
      httpStatus: failure.httpStatus,
      errorCode: failure.code ? failure.code.slice(0, 50) : null,
      reason: failure.reason,
    };

    const logLine = JSON.stringify({
      event:
        failure.kind === SyncRejectionKind.REJECTED
          ? 'visit_sync_rejected'
          : 'visit_sync_failed',
      ...entry,
    });
    if (failure.kind === SyncRejectionKind.REJECTED) {
      this.logger.warn(logLine);
    } else {
      this.logger.error(
        logLine,
        error instanceof Error ? error.stack : undefined,
      );
    }

    try {
      await this.syncRejectionRepository.save(
        this.syncRejectionRepository.create(entry),
      );
    } catch (saveError) {
      this.logger.error(
        'Failed to record sync rejection',
        saveError instanceof Error ? saveError.stack : String(saveError),
      );
    }
  }

  private async logBulkSyncActivity(
    results: BulkVisitSyncResult[],
    user: AuthTokenPayload,
  ): Promise<void> {
    const { description, hasProblems } = summarizeBulkSync(results);
    const entry = {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Visit',
      description,
    };
    try {
      if (hasProblems) {
        await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_VISIT, entry);
      } else {
        await this.activityLogger.success(ACTIVITY_LOGS.CREATE_VISIT, entry);
      }
    } catch (error) {
      // Visits are already committed; a failed audit write must not make the device retry.
      this.logger.error(
        'Failed to write bulk sync activity log',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async runBulkVisitSideEffects(
    persisted: SyncedVisitPair[],
    orgId: string,
  ): Promise<Map<string, string>> {
    const completionWarnings = new Map<string, string>();
    for (const { source: sourceVisit, visit, previousStatus } of persisted) {
      if (visit.hasTimeOverlap) {
        void this.actionItemService
          .createShiftTimeOverlapAlert(
            visit.id,
            orgId,
            visit.dspId ?? null,
            visit.clientId,
          )
          .catch(() => undefined);
        void this.notifyOverlapToAdminsAndDsp(
          orgId,
          visit.dspId ?? null,
          visit.clientId,
        ).catch(() => undefined);
      }

      void this.workflowEngine
        .evaluateEventTriggers(
          orgId,
          TargetObject.VISIT,
          TriggerType.CREATION,
          {
            visit,
          },
        )
        .catch((err) =>
          console.error(
            '[WorkflowEngine] bulk visit creation triggers failed',
            err,
          ),
        );

      if (
        visit.status === SHIFT_STATUS.RUNNING &&
        visit.startedAt &&
        !visit.endedAt
      ) {
        void this.workflowEngine
          .evaluateEventTriggers(
            orgId,
            TargetObject.SHIFT,
            TriggerType.STARTED,
            {
              visit,
              payload: {
                visitId: visit.id,
                dspId: visit.dspId,
                clientId: visit.clientId,
                startedAt: visit.startedAt,
                endedAt: null,
              },
            },
          )
          .catch((err) =>
            console.error('[WorkflowEngine] shift started trigger failed', err),
          );

        if (visit.clientId && visit.dspId) {
          const visitMonth = moment(visit.startedAt).utc().format('YYYY-MM');
          void this.triggerRemainingHoursAlertsIfEligible(
            {
              id: visit.id,
              clientId: visit.clientId,
              orgId,
              dspId: visit.dspId,
            },
            visitMonth,
          );
        }
      }

      if (
        visit.status === SHIFT_STATUS.COMPLETED &&
        this.isTruthyBoolean(
          sourceVisit?.isManualTimeEntry ?? visit.isManualTimeEntry,
        )
      ) {
        void this.actionItemService
          .createShiftFormSubmissionAlert(visit.id)
          .catch((err) =>
            this.logger.error(
              `Failed to create shift form submission alert for visit ${visit.id}`,
              err,
            ),
          );
      }

      // HIGH-BUG-05: an offline clock-out reached COMPLETED but never ran the
      // completion work, so hours were never deducted, the care session stayed
      // open and queued shifts never activated. previousStatus keeps a
      // re-upload of an already-completed shift from running it a second time.
      if (
        visit.status === SHIFT_STATUS.COMPLETED &&
        previousStatus !== SHIFT_STATUS.COMPLETED
      ) {
        // Per-row isolation, matching the effects above: one bad row must not
        // abandon the rest of the batch.
        try {
          const warning = await this.runSyncedVisitCompletion(visit, orgId);
          if (warning) completionWarnings.set(visit.id, warning);
        } catch (err) {
          this.logger.error(
            `Completion side effects failed for synced visit ${visit.id}`,
            err instanceof Error ? err.stack : String(err),
          );
          completionWarnings.set(
            visit.id,
            err instanceof Error ? err.message : String(err),
          );
        }
      }
    }
    return completionWarnings;
  }

  /**
   * The completion work an online clock-out performs in update(): deduct hours
   * and mileage, close the care session, and activate anything queued behind
   * the shift. Shared so an offline clock-out lands in the same state.
   */
  private async runSyncedVisitCompletion(
    visit: Visit,
    orgId: string,
  ): Promise<string | null> {
    // Hours and mileage failures are reported and left for the reconciler.
    // They must not skip closing the care session or starting the queue.
    let warning: string | null = null;
    try {
      await this.applyBillableHoursDeductionIfEligible(
        visit.id,
        SHIFT_STATUS.COMPLETED,
        visit.dspId ?? undefined,
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      warning = reason;
      await this.visitRepository
        .update(visit.id, {
          hoursReconcileSkipReason: reason.slice(0, 500),
        })
        .catch(() => undefined);
    }

    try {
      await this.applyMileageDeductionIfEligible(
        visit.id,
        SHIFT_STATUS.COMPLETED,
        visit.dspId ?? undefined,
      );
    } catch (err) {
      warning = warning ?? (err instanceof Error ? err.message : String(err));
    }

    if (!visit.clientId) return warning;

    // Kept non-fatal and post-commit exactly as the online path has it: a care
    // session failure must not fail the clock-out.
    await this.dataSource
      .transaction(async (txManager) => {
        await this.careSessionService.onVisitEnded(txManager, visit, orgId);
      })
      .catch((err) =>
        this.logger.error('Care session end failed for synced visit', err),
      );

    const activatedVisits = await this.activateQueuedVisits(
      visit.clientId,
      orgId,
    );
    for (const activatedVisit of activatedVisits) {
      const clientName = activatedVisit.patient
        ? `${activatedVisit.patient.firstName || ''} ${activatedVisit.patient.lastName || ''}`.trim()
        : 'your client';
      void this.notificationService
        .saveAndEmitNotification(activatedVisit.dspId, {
          event: NotificatinEvent.SHIFT_IS_RUNNING,
          title: 'Clock-in Activated',
          message: `You're now clocked in for ${clientName || 'your client'}`,
          status: NotificationStatus.UNREAD,
        })
        .catch(() => undefined);
    }
    return warning;
  }

  /**
   * A retry of a completed shift that carries the same status and times is not
   * an edit. Used so a lost sync response can be replayed after the lock window.
   */
  private completedRetryIsUnchanged(
    existing: Visit,
    incoming: CreateVisitDto | UpdateVisitDto,
  ): boolean {
    if (incoming.status && incoming.status !== existing.status) return false;
    const sameInstant = (
      stored: Date | null | undefined,
      next: Date | string | null | undefined,
    ) => {
      if (next == null || next === '') return true;
      const nextMs = new Date(next).getTime();
      if (Number.isNaN(nextMs)) return true;
      const storedMs = stored ? new Date(stored).getTime() : NaN;
      return storedMs === nextMs;
    };
    return (
      sameInstant(existing.startedAt, incoming.startedAt) &&
      sameInstant(existing.endedAt, incoming.endedAt)
    );
  }

  /**
   * Visits modified after `time`, for offline sync. MED-BUG-13: paged oldest
   * change first, so a long-absent device catches up over several syncs
   * instead of pulling every visit and log at once. Tracking logs are only
   * attached to in-progress visits.
   */
  async getModifiedVisitsPage(
    userId?: string,
    time?: Date,
    limit: number = MODIFIED_VISITS_PAGE_LIMIT,
  ): Promise<{ visits: Visit[]; hasMore: boolean }> {
    const qb = this.visitRepository
      .createQueryBuilder('visit')
      .leftJoin('visit.patient', 'patient')
      .select([
        'visit',
        'patient.id',
        'patient.firstName',
        'patient.lastName',
        'patient.address',
      ]);

    if (time) {
      qb.andWhere('visit.updatedAt > :time', { time });
    } else {
      qb.andWhere('visit.updatedAt != visit.createdAt');
    }

    if (userId) {
      qb.andWhere('visit.dspId = :userId', { userId });
    }

    // One extra row tells us whether another page follows.
    const rows = await qb
      .orderBy('visit.updatedAt', 'ASC')
      .addOrderBy('visit.id', 'ASC')
      .take(limit + 1)
      .getMany();
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    const withRelations = await this.attachHistoryRelations(pageRows, {
      trackingLogsFor: (visit) => needsTrackingLogs(visit.status),
    });
    const visits = await Promise.all(
      withRelations.map(async (visit) =>
        this.transformVisit(
          this.sanitizeVisitForRole(visit, { role: Roles.DSP }),
        ),
      ),
    );
    return { visits, hasMore };
  }

  //visits modified after time
  async getModifiedVisits(userId?: string, time?: Date): Promise<Visit[]> {
    const { visits } = await this.getModifiedVisitsPage(userId, time);
    return visits;
  }

  /** Watermark for a delta page; see resolveDeltaSyncedAt. */
  resolveModifiedVisitsSyncedAt(
    capturedAt: string,
    visits: Visit[],
    hasMore: boolean,
  ): string {
    return resolveDeltaSyncedAt(capturedAt, visits, hasMore);
  }

  //visits deleted after time
  async getDeletedVisits(userId?: string, time?: Date): Promise<Visit[]> {
    const qb = this.visitRepository
      .createQueryBuilder('visit')
      .withDeleted() // 👈 equivalent of paranoid: false
      .select(['visit.id']);

    if (time) {
      qb.andWhere('visit.deletedAt > :time', { time });
    } else {
      qb.andWhere('visit.deletedAt IS NOT NULL');
    }

    if (userId) {
      qb.andWhere('visit.dspId = :userId', { userId });
    }

    return await qb.getMany();
  }

  async getVisitById(id: string, user?: AuthTokenPayload) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }
    try {
      const qb = this.visitRepository
        .createQueryBuilder('visit')
        .leftJoinAndSelect('visit.patient', 'patient')
        .leftJoinAndSelect('visit.shiftLogHistory', 'visit_log_history')
        .leftJoinAndSelect('visit.breakIntervals', 'break_intervals')
        .select([
          'visit',
          'patient.id',
          'patient.firstName',
          'patient.lastName',
          'patient.address',
          'visit_log_history',
          'break_intervals',
        ])
        .where('visit.id = :id', { id });

      const orgId = user?.org_id;
      if (orgId) {
        qb.andWhere('visit.orgId = :orgId', { orgId });
      }

      const visit = await qb.getOne();
      if (!visit) {
        throw new NotFoundException('Shift not found');
      }
      if (user?.role === Roles.DSP && visit.dspId !== user.id) {
        throw new NotFoundException('Shift not found');
      }
      const sanitized = this.sanitizeVisitForRole(visit, user);
      const transformed = await this.transformVisit(sanitized);
      const [annotated] = await this.attachDerivedServiceClassification(
        await this.attachHadTwoToOneCare([transformed]),
      );
      return annotated;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new BadRequestException('Error in getVisitById');
    }
  }

  async getFamilyFreeformNotesForVisit(
    id: string,
    user: AuthTokenPayload,
    page = 1,
    limit = 10,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }
    const orgId = user.org_id;
    if (!orgId) {
      throw new ForbiddenException('Organization not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const take = Math.min(Math.max(limit, 1), 50);
    const safePage = Math.max(page, 1);
    const skip = (safePage - 1) * take;

    const [notes, total] =
      await this.familyShiftFreeformNoteRepository.findAndCount({
        where: { visitId: id },
        relations: ['shiftCarePlanItem', 'authorUser'],
        order: { createdAt: 'DESC' },
        take,
        skip,
      });

    return successResponse({
      notes: notes.map((note) => ({
        id: note.id,
        noteScope:
          note.noteScope ??
          (note.shiftCarePlanItemId
            ? FamilyShiftFreeformNoteScope.ITEM
            : FamilyShiftFreeformNoteScope.SHIFT),
        shiftCarePlanItemId: note.shiftCarePlanItemId,
        shiftCarePlanItemLabel: note.shiftCarePlanItem?.label ?? null,
        authorUserId: note.authorUserId,
        authorName: note.authorUser
          ? combineName({
              names: [
                note.authorUser.firstName ?? '',
                note.authorUser.lastName ?? '',
              ],
            }).trim() || null
          : null,
        content: note.content,
        createdAt: note.createdAt.toISOString(),
        updatedAt: note.updatedAt.toISOString(),
      })),
      total,
      page: safePage,
      limit: take,
      totalPages: Math.ceil(total / take),
    });
  }

  private async attachDerivedServiceClassification<
    T extends {
      careSessionId?: string | null;
      startedAt?: Date | string | null;
      endedAt?: Date | string | null;
      scheduledStartAt?: Date | string | null;
      scheduledEndAt?: Date | string | null;
      eXPRESServiceClassification?: eXPRESServiceClassification | null;
      breakIntervals?: VisitBreakInterval[];
      hadTwoToOneCare?: boolean;
    },
  >(
    visits: T[],
  ): Promise<
    Array<
      T & {
        derivedEXPRESServiceClassification: eXPRESServiceClassification | null;
      }
    >
  > {
    const sessionIds = Array.from(
      new Set(
        visits
          .map((v) => v.careSessionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const intervalsBySession = new Map<string, CareStaffingInterval[]>();
    if (sessionIds.length > 0) {
      const intervals = await this.dataSource
        .getRepository(CareStaffingInterval)
        .find({ where: { careSessionId: In(sessionIds) } });
      for (const interval of intervals) {
        const list = intervalsBySession.get(interval.careSessionId) ?? [];
        list.push(interval);
        intervalsBySession.set(interval.careSessionId, list);
      }
    }

    return visits.map((visit) => {
      const sessionIntervals = visit.careSessionId
        ? (intervalsBySession.get(visit.careSessionId) ?? [])
        : [];

      const derived = deriveDominantServiceClassification(
        visit,
        visit.breakIntervals ?? [],
        sessionIntervals.map((interval) => ({
          ratio: interval.ratio,
          provider: interval.provider,
          startedAt: interval.startedAt,
          endedAt: interval.endedAt,
        })),
        visit.endedAt ? undefined : { endFallback: new Date() },
      );

      let resolved = derived ? (derived as eXPRESServiceClassification) : null;

      if (
        !visit.eXPRESServiceClassification &&
        visit.hadTwoToOneCare &&
        resolved === eXPRESServiceClassification.NA
      ) {
        resolved = eXPRESServiceClassification.ZC;
      }

      return {
        ...visit,
        derivedEXPRESServiceClassification: resolved,
      };
    });
  }

  private async attachHadTwoToOneCare<
    T extends {
      id?: string;
      careSessionId?: string | null;
      startedAt?: Date | string | null;
      endedAt?: Date | string | null;
    },
  >(visits: T[]): Promise<Array<T & { hadTwoToOneCare: boolean }>> {
    const flags = await this.careSessionService.getHadTwoToOneCareFlags(
      visits
        .filter((v): v is T & { id: string } => !!v.id)
        .map((v) => ({
          id: v.id,
          careSessionId: v.careSessionId,
          startedAt: v.startedAt,
          endedAt: v.endedAt,
        })),
    );
    return visits.map((visit) => ({
      ...visit,
      hadTwoToOneCare: visit.id ? flags.get(visit.id) === true : false,
    }));
  }

  async validateAiSubmit(
    visitId: string,
    actor: AuthTokenPayload,
    draft?: AiValidateSubmitDto,
  ) {
    if (!isUuidSegment(visitId)) {
      throw new NotFoundException('Shift not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id: visitId, deletedAt: IsNull() },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const orgId = actor?.org_id;
    if (!orgId || visit.orgId !== orgId) {
      throw new ForbiddenException('Not authorized for this shift.');
    }

    if (actor?.role === Roles.DSP && visit.dspId !== actor.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const draftUpdate = buildAiValidateSubmitDraftUpdate(draft);
    if (draftUpdate) {
      await this.visitRepository.update(visitId, {
        ...draftUpdate,
        updatedBy: actor.id ?? null,
      });
      Object.assign(visit, draftUpdate);
    }

    const userId = actor.id ?? '';

    let validationResponse: unknown = null;
    let validationErrorType: 'timeout' | 'unavailable' | 'http' | null = null;
    let validationError: string | null = null;
    try {
      const result = await this.shiftSummaryClient.validateCarePlan(visitId, {
        orgId,
        userId,
      });
      validationResponse = result.data;
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : null;
      validationErrorType =
        status === 504
          ? 'timeout'
          : status && status < 500
            ? 'http'
            : 'unavailable';
      validationError =
        error instanceof Error ? error.message : validationErrorType;
    }

    const validation = buildAiValidationSubmitResult({
      validationResponse,
      errorType: validationErrorType,
    });

    await this.visitRepository.update(visitId, {
      aiValidationStatus: validation.status,
      aiMissingCarePlans: validation.missingCarePlans,
      aiValidatedAt: new Date(),
      aiValidationError: validation.errorType ? validationError : null,
      aiIncidentDetected: false,
      aiIncidentPayload: null,
    });

    return validation;
  }

  async blurBlankDetect(imageBase64: string, actor: AuthTokenPayload) {
    const orgId = requireOrgId(actor);
    const { data } = await this.shiftSummaryClient.blurBlankDetect(
      imageBase64,
      {
        orgId,
        userId: actor?.id,
      },
    );
    return data;
  }

  async rephraseText(text: string, actor: AuthTokenPayload) {
    const orgId = requireOrgId(actor);
    const { data } = await this.shiftSummaryClient.rephraseText(text.trim(), {
      orgId,
      userId: actor?.id,
    });
    return data;
  }

  async update(
    id: string,
    updateVisitDto: UpdateVisitDto,
    actor?: AuthTokenPayload,
  ) {
    if (!isUuidSegment(id)) {
      throw new NotFoundException('Shift not found');
    }
    const visit = await this.visitRepository
      .createQueryBuilder('visit')
      .where('visit.id = :id', { id })
      .getOne();

    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    // MED-BUG-06: approved (exported) shifts are locked, and the generic edit
    // path only allows the status changes in SHIFT_STATUS_TRANSITIONS.
    assertShiftEditAllowed(visit.status, updateVisitDto.status);

    const org = await this.orgRepository.findOne({
      where: { id: visit.orgId },
      select: ['id', 'completedShiftsLockValue', 'completedShiftsLockUnit'],
    });

    const submittedAtForLock = visit.submittedAt ?? visit.endedAt;
    if (
      visit.status === SHIFT_STATUS.COMPLETED &&
      isCompletedShiftLocked(
        submittedAtForLock,
        org?.completedShiftsLockValue,
        org?.completedShiftsLockUnit,
      )
    ) {
      throw new BadRequestException(
        'This completed shift is locked and can no longer be edited.',
      );
    }

    const allowedFields: (keyof Visit)[] = [
      'startedAt',
      'endedAt',
      'submittedAt',
      'serviceType',
      'notes',
      'address',
      'latitude',
      'longitude',
      'gpsAccuracy',
      'draft',
      'status',
      'attestation',
      'attestationName',
      'clientPresent',
      'clientPresentNote',
      'followUp',
      'followUpNote',
      'medicationReviewed',
      'medicationReviewedNote',
      'medicationSupportProvided',
      'safetyCheck',
      'safetyCheckNote',
      'carePlanChecklistCompletion',
      'filePaths',
      'signature',
      'scheduledStartAt',
      'scheduledEndAt',
      'activatedAt',
      'queuePosition',
      'mileageAmount',
      'mileageDestinations',
      'mileageSupportedNeed',
      'isManualTimeEntry',
      'isAdminOnly',
      'adminTimeReason',
    ];

    const payLoad: Record<string, unknown> = {
      orgId: visit.orgId,
      updatedBy: actor?.id,
    };

    if (updateVisitDto.clientId) {
      payLoad.clientId = updateVisitDto.clientId;
    }

    for (const field of allowedFields) {
      if (updateVisitDto[field] !== undefined) {
        payLoad[field] = updateVisitDto[field];
      }
    }

    // Clock-in GPS lives on visit.latitude/longitude. Clock-out GPS belongs on
    // the END shift log (see normalizeShiftLogs / break intervals) — never
    // overwrite start coordinates once they are set.
    if (this.hasValidGeo(visit.latitude, visit.longitude)) {
      delete payLoad.latitude;
      delete payLoad.longitude;
      delete payLoad.gpsAccuracy;
    }

    if (visit.isAdminOnly) {
      payLoad.isAdminOnly = true;
    } else if (payLoad.isAdminOnly !== true) {
      const targetClientId =
        (payLoad.clientId as string | undefined) ?? visit.clientId;
      const targetClient = targetClientId
        ? await this.patientRepository.findOne({
            where: { id: targetClientId },
            select: ['id', 'firstName', 'lastName'],
          })
        : null;
      if (resolveIsAdminOnly({ requested: false, client: targetClient })) {
        payLoad.isAdminOnly = true;
      }
    }
    if (typeof payLoad.adminTimeReason === 'string') {
      payLoad.adminTimeReason = payLoad.adminTimeReason.trim() || null;
    }

    if (updateVisitDto.dateOfService !== undefined) {
      const actorRole = actor?.role as Roles | undefined;
      if (!actorRole || ![Roles.ADMIN, Roles.SUPERADMIN].includes(actorRole)) {
        throw new ForbiddenException(
          'Only administrators can edit the date of service.',
        );
      }
      payLoad.dateOfService = this.toDateOnly(updateVisitDto.dateOfService);
    }

    if (payLoad.scheduledStartAt !== undefined) {
      payLoad.scheduledStartAt = this.sanitizeDate(payLoad.scheduledStartAt);
      if (updateVisitDto.dateOfService === undefined) {
        payLoad.dateOfService = this.deriveDateOfServiceFromScheduledStart(
          payLoad.scheduledStartAt,
        );
      }
    }

    if (payLoad.scheduledEndAt !== undefined) {
      payLoad.scheduledEndAt = this.sanitizeDate(payLoad.scheduledEndAt);
    }

    if (
      visit.startedAt &&
      (visit.status === SHIFT_STATUS.RUNNING ||
        visit.status === SHIFT_STATUS.PENDING_CLOCKIN)
    ) {
      delete payLoad.scheduledStartAt;
      delete payLoad.scheduledEndAt;
      // Clock-in time is immutable while a shift is active (admin time-card flow is separate).
      delete payLoad.startedAt;
    }

    const becomingCompleted =
      payLoad.status === SHIFT_STATUS.COMPLETED &&
      visit.status !== SHIFT_STATUS.COMPLETED;
    let finalStatus = (payLoad.status as string) ?? visit.status;
    let resolvedQueuePosition: number | undefined;
    let blackoutException: BlackoutExceptionRequest | null = null;
    const forceSubmit =
      updateVisitDto.forceSubmit === true ||
      (updateVisitDto.forceSubmit as unknown) === 'true';

    if (
      finalStatus === SHIFT_STATUS.RUNNING ||
      finalStatus === SHIFT_STATUS.COMPLETED ||
      finalStatus === SHIFT_STATUS.PENDING_CLOCKIN
    ) {
      payLoad.draft = false;
    }

    if (becomingCompleted) {
      // Clock-out from a running shift: every required care-supports item
      // must be checked first. Unchecked optional items become SKIPPED below,
      // once the shift is saved.
      if (visit.status === SHIFT_STATUS.RUNNING) {
        await this.shiftCarePlanService.assertRequiredItemsChecked(id);
      }

      const carePlanItemCount =
        await this.shiftCarePlanService.countCarePlanItemsForVisit(id);
      const finalizeCheck = canFinalizeShiftWithAiValidation({
        forceSubmit,
        aiValidationStatus: visit.aiValidationStatus,
        aiValidatedAt: visit.aiValidatedAt,
        requiresAiValidation: carePlanItemCount > 0,
      });
      if (!finalizeCheck.allowed) {
        throw new BadRequestException(finalizeCheck.reason);
      }

      if (forceSubmit) {
        payLoad.aiForceSubmitted = true;
        payLoad.aiValidationStatus = AiValidationStatus.BYPASSED;
        if (visit.aiSummary) {
          payLoad.aiSummary = visit.aiSummary;
        }
      }
    }

    if (!this.isDateOfServiceOnlyUpdate(updateVisitDto)) {
      this.assertCompletedVisitNotes({
        ...(visit as unknown as Record<string, unknown>),
        ...payLoad,
        status: finalStatus,
      });
    }

    const incomingShiftLogs = updateVisitDto.shiftLogs
      ? this.parseShiftLogs(updateVisitDto.shiftLogs)
      : [];
    {
      const actorIsAdmin = [Roles.ADMIN, Roles.SUPERADMIN].includes(
        actor?.role as Roles,
      );
      // An admin editing someone else's shift (time-card edits) is not forced
      // to supply geo/notes; the shift is flagged at approval/billing instead.
      const updateCaptureExempt =
        (actorIsAdmin && actor?.id !== visit.dspId) ||
        this.isTruthyBoolean(payLoad.isManualTimeEntry) ||
        visit.isManualTimeEntry === true ||
        this.isTruthyBoolean(payLoad.isAdminOnly) ||
        visit.isAdminOnly === true;
      const becomingRunning =
        finalStatus === SHIFT_STATUS.RUNNING &&
        visit.status !== SHIFT_STATUS.RUNNING &&
        visit.status !== SHIFT_STATUS.PENDING_CLOCKIN;
      if (becomingRunning || becomingCompleted) {
        this.assertShiftCaptureRequirements({
          phase: becomingCompleted ? 'clockOut' : 'clockIn',
          latitude: payLoad.latitude ?? updateVisitDto.latitude,
          longitude: payLoad.longitude ?? updateVisitDto.longitude,
          existingLatitude: visit.latitude,
          existingLongitude: visit.longitude,
          shiftLogs: incomingShiftLogs,
          notes: (payLoad.notes as string | undefined) ?? visit.notes,
          exempt: updateCaptureExempt,
        });
      }
    }
    if (incomingShiftLogs.length > 0) {
      this.buildBreakIntervals(
        id,
        incomingShiftLogs,
        finalStatus === SHIFT_STATUS.COMPLETED,
        (payLoad.endedAt as Date | undefined) ?? visit.endedAt,
      );
    }
    this.assertAdminTimeReasonIfRequired({
      status: finalStatus,
      isAdminOnly: Boolean(payLoad.isAdminOnly ?? visit.isAdminOnly),
      adminTimeReason:
        (payLoad.adminTimeReason as string | null | undefined) ??
        visit.adminTimeReason,
      shiftLogs: incomingShiftLogs,
    });

    if (finalStatus === SHIFT_STATUS.COMPLETED) {
      if (visit.submittedAt) {
        payLoad.submittedAt = visit.submittedAt;
      } else if (becomingCompleted) {
        payLoad.submittedAt =
          this.sanitizeDate(payLoad.submittedAt) ?? new Date();
      }
    } else {
      delete payLoad.submittedAt;
    }

    const effectiveClientId = (payLoad.clientId as string) ?? visit.clientId;
    const effectiveStartedAt = (payLoad.startedAt as Date) ?? visit.startedAt;
    const effectiveEndedAt = (payLoad.endedAt as Date) ?? visit.endedAt;

    // HIGH-BUG-06: a clock-out at or before the clock-in is never valid.
    assertEndAfterStart(effectiveStartedAt, effectiveEndedAt);

    await this.applyMileageFieldsToPayload(
      updateVisitDto,
      visit,
      payLoad,
      effectiveClientId,
      becomingCompleted,
    );

    let hasTimeOverlap = false;
    if (effectiveClientId && effectiveStartedAt && effectiveEndedAt) {
      const overlapResult = await this.checkClientTimeOverlap(
        effectiveClientId,
        visit.orgId,
        effectiveStartedAt,
        effectiveEndedAt,
        id,
      );
      if (overlapResult.hasOverlap) {
        hasTimeOverlap = true;
        payLoad.hasTimeOverlap = true;
      }
    }

    const isNewClockIn =
      finalStatus === SHIFT_STATUS.RUNNING &&
      visit.status !== SHIFT_STATUS.RUNNING &&
      visit.status !== SHIFT_STATUS.PENDING_CLOCKIN;

    const becameRunning =
      finalStatus === SHIFT_STATUS.RUNNING &&
      visit.status !== SHIFT_STATUS.RUNNING;

    // CRIT-BUG-03: the hours check used to run ~470 lines below, long after the
    // status was persisted and the queue activated, so a client with too few
    // hours left the shift COMPLETED with no deduction. Running it here keeps
    // the 400 but leaves status, queue and ledger untouched.
    //
    // Every guard below mirrors applyBillableHoursDeductionIfEligible. The
    // deduction itself is written in the same transaction as the COMPLETED
    // status (persistVisitWithCompletionDeductions), so a balance that changes
    // between this check and the write still rolls the whole clock-out back.
    let plannedHoursDeduction: PlannedHoursDeduction | null = null;
    const clockInBeingRemoved =
      payLoad.startedAt !== undefined && !payLoad.startedAt;
    if (
      finalStatus === SHIFT_STATUS.COMPLETED &&
      !clockInBeingRemoved &&
      effectiveClientId &&
      effectiveStartedAt &&
      effectiveEndedAt &&
      !(payLoad.isAdminOnly ?? visit.isAdminOnly)
    ) {
      const alreadyDeducted =
        visit.hoursSubtracted &&
        (await this.patientHoursService.hasClockInDeductionForVisit(id));

      if (!alreadyDeducted) {
        const projectedIntervals = await this.projectBreakIntervals(
          id,
          incomingShiftLogs,
          true,
          effectiveEndedAt,
        );
        const hoursVisit = {
          clientId: effectiveClientId,
          orgId: visit.orgId,
          startedAt: effectiveStartedAt,
          endedAt: effectiveEndedAt,
          scheduledStartAt:
            (payLoad.scheduledStartAt as Date) ?? visit.scheduledStartAt,
          scheduledEndAt:
            (payLoad.scheduledEndAt as Date) ?? visit.scheduledEndAt,
        };
        await this.assertBillableHoursAvailable(
          hoursVisit,
          projectedIntervals,
          { allowHoursOverflow: forceSubmit },
        );
        const hoursToSubtract =
          Math.round(
            this.getBillableDurationHours(hoursVisit, projectedIntervals) * 100,
          ) / 100;
        if (hoursToSubtract > 0) {
          const poolBreakdown = await this.computePoolBreakdown(
            {
              id,
              careSessionId: visit.careSessionId,
              startedAt: effectiveStartedAt,
              endedAt: effectiveEndedAt,
            },
            projectedIntervals,
          );
          plannedHoursDeduction = {
            amount: hoursToSubtract,
            month: moment(effectiveEndedAt).utc().format('YYYY-MM'),
            poolBreakdown:
              Object.keys(poolBreakdown).length > 0 ? poolBreakdown : undefined,
            resetStaleFlag: Boolean(visit.hoursSubtracted),
            allowOverflow: forceSubmit,
          };
        }
      }
    }

    // Same rule as hours: a mileage failure must happen before COMPLETED is
    // saved, and the deduction is written in the same transaction.
    let plannedMileageDeduction: PlannedMileageDeduction | null = null;
    if (finalStatus === SHIFT_STATUS.COMPLETED && effectiveClientId) {
      const mileageAmount = this.parseMileageAmount(
        payLoad.mileageAmount !== undefined
          ? payLoad.mileageAmount
          : visit.mileageAmount,
      );
      if (
        mileageAmount != null &&
        mileageAmount > 0 &&
        !visit.mileageSubtracted
      ) {
        const visitMonth = moment(
          effectiveEndedAt ?? effectiveStartedAt ?? new Date(),
        )
          .utc()
          .format('YYYY-MM');
        const remainingMiles =
          await this.patientMilesService.getBalanceForMonth(
            effectiveClientId,
            visit.orgId,
            visitMonth,
          );
        if (mileageAmount > remainingMiles) {
          throw new BadRequestException(
            `Cannot submit shift: mileage (${mileageAmount.toFixed(2)}) exceeds available miles (${remainingMiles.toFixed(2)}).`,
          );
        }
        plannedMileageDeduction = { amount: mileageAmount, month: visitMonth };
      }
    }

    let clockInPersisted = false;
    if (isNewClockIn && effectiveClientId) {
      const projectedStart = effectiveStartedAt ?? new Date();
      const projectedEnd =
        (payLoad.scheduledEndAt as Date) ?? visit.scheduledEndAt ?? null;

      const clockInDspId = visit.dspId ?? (actor?.id as string);
      if (clockInDspId) {
        blackoutException = await this.blackoutTimeService.assertClockInAllowed(
          {
            orgId: visit.orgId,
            clientId: effectiveClientId,
            dspId: clockInDspId,
            exceptionRequestId: updateVisitDto.blackoutExceptionRequestId,
            at: projectedStart,
          },
        );

        await this.assertCareChangeAckForNewClockIn({
          orgId: visit.orgId,
          clientId: effectiveClientId,
          dspId: clockInDspId,
        });
      }

      await this.checkProjectedOverlapAtClockIn(
        effectiveClientId,
        visit.orgId,
        projectedStart,
        projectedEnd,
        id,
      );

      await this.dataSource.transaction(async (manager) => {
        await this.assertSameDayOpenShiftGate(
          manager,
          effectiveClientId,
          visit.orgId,
          visit.dspId,
          projectedStart,
          id,
        );
        const scheduledGate = await this.resolveScheduledSlotOrderGate(
          manager,
          visit,
        );
        const resolved = scheduledGate.blocked
          ? {
              status: SHIFT_STATUS.PENDING_CLOCKIN,
              queuePosition: scheduledGate.queuePosition,
            }
          : await this.resolveClockInExclusivity(
              manager,
              effectiveClientId,
              visit.orgId,
              SHIFT_STATUS.RUNNING,
              id,
            );
        payLoad.status = resolved.status;
        finalStatus = resolved.status;
        if (resolved.queuePosition != null) {
          payLoad.queuePosition = resolved.queuePosition;
          resolvedQueuePosition = resolved.queuePosition;
        }
        if (
          finalStatus === SHIFT_STATUS.RUNNING &&
          visit.scheduleSlotOrder === 2 &&
          visit.scheduleId
        ) {
          const primary = await this.findScheduledPrimaryVisit(manager, visit);
          if (primary) payLoad.handoffSourceVisitId = primary.id;
        }
        if (blackoutException && finalStatus === SHIFT_STATUS.RUNNING) {
          await this.blackoutTimeService.consumeException(
            blackoutException,
            id,
            manager,
          );
        }
        await manager.getRepository(Visit).update(id, payLoad);
      });
      clockInPersisted = true;
    }

    let mileageDeductedWithStatus = false;
    if (!clockInPersisted) {
      if (plannedHoursDeduction || plannedMileageDeduction) {
        const applied = await this.persistVisitWithCompletionDeductions(
          id,
          payLoad,
          effectiveClientId,
          plannedHoursDeduction,
          plannedMileageDeduction,
          actor?.id ?? visit.dspId ?? undefined,
        );
        mileageDeductedWithStatus = applied.mileage;
        if (applied.hours && plannedHoursDeduction) {
          await this.afterHoursDeducted(
            {
              id,
              clientId: effectiveClientId,
              orgId: visit.orgId,
              dspId: visit.dspId,
            },
            plannedHoursDeduction.month,
          );
        }
      } else {
        await this.visitRepository.update(id, payLoad);
      }
    }

    if (
      isNewClockIn &&
      finalStatus === SHIFT_STATUS.RUNNING &&
      effectiveClientId
    ) {
      const visitForSession = await this.visitRepository.findOne({
        where: { id },
        relations: ['patient'],
      });
      if (
        visitForSession?.startedAt &&
        !visitForSession.endedAt &&
        visitForSession.status === SHIFT_STATUS.RUNNING
      ) {
        void this.dataSource
          .transaction(async (txManager) => {
            await this.careSessionService.onVisitBecameRunning(
              txManager,
              visitForSession,
              visit.orgId,
            );
          })
          .catch((err) => this.logger.error('Care session open failed', err));
      }
    }

    if (becameRunning && effectiveClientId) {
      const clockInDspId = visit.dspId ?? (actor?.id as string);
      if (clockInDspId) {
        const visitMonth = moment(effectiveStartedAt ?? new Date())
          .utc()
          .format('YYYY-MM');
        await this.triggerRemainingHoursAlertsIfEligible(
          {
            id,
            clientId: effectiveClientId,
            orgId: visit.orgId,
            dspId: clockInDspId,
          },
          visitMonth,
        );
      }
    }

    // Clock-out can land after the shift is already COMPLETED (retry, offline
    // sync, or an admin edit), so the alert must follow the review status
    // rather than the completed transition.
    if (
      payLoad.mileageAmount != null &&
      Number(payLoad.mileageAmount) > 0 &&
      payLoad.mileageReviewStatus === MileageReviewStatus.PENDING
    ) {
      try {
        await this.actionItemService.createMileageClaimAlert(id);
      } catch (err) {
        this.logger.error('Mileage claim alert failed', err);
      }
    }

    if (
      finalStatus === SHIFT_STATUS.RUNNING &&
      visit.scheduleSlotOrder === 1 &&
      visit.scheduleId
    ) {
      const updatedPrimary = await this.visitRepository.findOne({
        where: { id },
      });
      if (updatedPrimary) {
        await this.dataSource.transaction((manager) =>
          this.promoteScheduledSecondarySlot(manager, updatedPrimary),
        );
      }
    }

    if (finalStatus === SHIFT_STATUS.PENDING_CLOCKIN && resolvedQueuePosition) {
      const client = await this.patientRepository.findOne({
        where: { id: effectiveClientId },
        select: ['firstName', 'lastName'],
      });
      const clientName =
        `${client?.firstName || ''} ${client?.lastName || ''}`.trim() ||
        'your client';
      void this.notificationService
        .saveAndEmitNotification(visit.dspId, {
          event: NotificatinEvent.SHIFT_IS_RUNNING,
          title: 'Queued for Client',
          message: `You are queued for ${clientName}. Position: #${resolvedQueuePosition}`,
          status: NotificationStatus.UNREAD,
        })
        .catch(() => undefined);
    }

    if (becomingCompleted && visit.clientId) {
      const completedVisit = await this.visitRepository.findOne({
        where: { id },
      });
      if (completedVisit) {
        await this.assignHandoffFromCompletedShift(
          this.visitRepository.manager,
          completedVisit,
        );
      }
    }

    if (becomingCompleted) {
      try {
        await this.shiftCarePlanService.skipUncheckedOptionalItems(
          id,
          actor?.id ?? visit.dspId ?? null,
        );
      } catch (err) {
        this.logger.error('Auto-skip of unchecked care supports failed', err);
      }
    }

    const docStatus =
      await this.shiftCarePlanService.computeDocumentationStatus(id);
    if (docStatus !== visit.documentationStatus) {
      await this.visitRepository.update(
        { id },
        {
          documentationStatus: docStatus,
          documentationIncompleteAt:
            docStatus === DocumentationStatus.INCOMPLETE ? new Date() : null,
        },
      );

      const refreshedVisit = await this.visitRepository.findOne({
        where: { id },
      });
      if (refreshedVisit) {
        if (docStatus === DocumentationStatus.INCOMPLETE) {
          this.eventEmitter.emit(
            'entity.lifecycle',
            new EntityLifecycleEvent(
              visit.orgId,
              'SHIFT_DOCUMENTATION',
              'INCOMPLETE',
              {
                visitId: id,
                clientId: refreshedVisit.clientId,
                dspId: refreshedVisit.dspId,
                documentationStatus: docStatus,
                documentationIncompleteAt:
                  refreshedVisit.documentationIncompleteAt,
              },
            ),
          );
        } else if (docStatus === DocumentationStatus.COMPLETE) {
          this.eventEmitter.emit(
            'entity.lifecycle',
            new EntityLifecycleEvent(
              visit.orgId,
              'SHIFT_DOCUMENTATION',
              'COMPLETED',
              {
                visitId: id,
                clientId: refreshedVisit.clientId,
                dspId: refreshedVisit.dspId,
                documentationStatus: docStatus,
              },
            ),
          );
        }
      }
    }
    if (effectiveEndedAt) {
      await this.actionItemService.resolveLongShiftClockOutAlerts(id);
      await this.actionItemService.resolveClockOutReminderAlerts(id);
    }
    if (effectiveEndedAt && docStatus === DocumentationStatus.INCOMPLETE) {
      await this.actionItemService.createShiftDocumentationIncompleteAlerts(id);
    }
    if (docStatus === DocumentationStatus.COMPLETE) {
      await this.actionItemService.resolveShiftDocumentationIncompleteAlerts(
        id,
      );
      await this.actionItemService.resolveIncompleteShiftEscalations(id);
    }

    this.triggerAiGenerationIfEligible(
      id,
      visit.orgId,
      finalStatus,
      visit.status,
      actor?.id,
    );

    if (hasTimeOverlap) {
      const dspId = (actor?.id as string) ?? visit.dspId ?? null;
      void this.actionItemService
        .createShiftTimeOverlapAlert(id, visit.orgId, dspId, effectiveClientId)
        .catch(() => undefined);
      void this.notifyOverlapToAdminsAndDsp(
        visit.orgId,
        dspId,
        effectiveClientId,
      ).catch(() => undefined);
    }

    if (becomingCompleted) {
      const manualTimeEntry =
        payLoad.isManualTimeEntry === true || visit.isManualTimeEntry === true;
      if (manualTimeEntry) {
        void this.actionItemService
          .createShiftFormSubmissionAlert(id)
          .catch((err) =>
            this.logger.error(
              `Failed to create shift form submission alert for visit ${id}`,
              err,
            ),
          );
      }
    }

    const becameCompletedOrCancelled =
      (finalStatus === SHIFT_STATUS.COMPLETED ||
        finalStatus === SHIFT_STATUS.CANCELLED) &&
      visit.status !== finalStatus;

    if (becameCompletedOrCancelled && visit.clientId) {
      void this.dataSource
        .transaction(async (txManager) => {
          await this.careSessionService.onVisitEnded(
            txManager,
            visit,
            visit.orgId,
            // MED-BUG-09: close the staffing interval at clock-out, not now.
            effectiveEndedAt,
          );
        })
        .catch((err) => this.logger.error('Care session end failed', err));

      const activatedVisits = await this.activateQueuedVisits(
        visit.clientId,
        visit.orgId,
      );
      for (const activatedVisit of activatedVisits) {
        const clientName = activatedVisit.patient
          ? `${activatedVisit.patient.firstName || ''} ${activatedVisit.patient.lastName || ''}`.trim()
          : 'your client';
        void this.notificationService
          .saveAndEmitNotification(activatedVisit.dspId, {
            event: NotificatinEvent.SHIFT_IS_RUNNING,
            title: 'Clock-in Activated',
            message: `You're now clocked in for ${clientName || 'your client'}`,
            status: NotificationStatus.UNREAD,
          })
          .catch(() => undefined);

        if (
          activatedVisit.startedAt &&
          !activatedVisit.endedAt &&
          activatedVisit.status === SHIFT_STATUS.RUNNING
        ) {
          void Promise.all([
            this.actionItemService
              .evaluateGeoFenceAlert(activatedVisit)
              .catch(() => undefined),
            this.actionItemService
              .evaluateRepeatedClockInGeofenceSuggestion(activatedVisit)
              .catch(() => undefined),
            this.actionItemService
              .evaluateStartDeviationAlert(activatedVisit)
              .catch(() => undefined),
          ]);
        }
      }
    }

    const previousVisit = visit;
    const visitForHours = await this.visitRepository.findOne({
      where: { id },
      relations: ['patient'],
    });

    const clockInRemoved =
      payLoad.startedAt !== undefined && !payLoad.startedAt;
    const becameDraft = payLoad.draft === true;
    const revertedFromCompleted =
      previousVisit.hoursSubtracted &&
      visit.status === SHIFT_STATUS.COMPLETED &&
      finalStatus !== SHIFT_STATUS.COMPLETED;
    const revertedMileageFromCompleted =
      previousVisit.mileageSubtracted &&
      visit.status === SHIFT_STATUS.COMPLETED &&
      finalStatus !== SHIFT_STATUS.COMPLETED;
    if (
      previousVisit.hoursSubtracted &&
      (clockInRemoved || becameDraft || revertedFromCompleted)
    ) {
      const hoursToRefund =
        await this.patientHoursService.getNetDeductionForVisit(id);
      if (hoursToRefund > 0) {
        await this.patientHoursService.refundClockInDeduction(
          previousVisit.clientId,
          hoursToRefund,
          id,
          actor?.id,
          previousVisit.endedAt
            ? moment(previousVisit.endedAt).utc().format('YYYY-MM')
            : undefined,
        );
      }
      await this.patientHoursService.refundPoolDeductions(
        previousVisit.clientId,
        id,
        actor?.id,
        previousVisit.endedAt
          ? moment(previousVisit.endedAt).utc().format('YYYY-MM')
          : undefined,
      );
      await this.visitRepository.update(id, { hoursSubtracted: false });
    }

    if (
      previousVisit.mileageSubtracted &&
      (clockInRemoved || becameDraft || revertedMileageFromCompleted)
    ) {
      const milesToRefund =
        await this.patientMilesService.getNetDeductionForVisit(id);
      if (milesToRefund > 0) {
        await this.patientMilesService.refundMileageDeduction(
          previousVisit.clientId,
          milesToRefund,
          id,
          actor?.id,
          previousVisit.endedAt
            ? moment(previousVisit.endedAt).utc().format('YYYY-MM')
            : undefined,
        );
      }
      await this.visitRepository.update(id, { mileageSubtracted: false });
    }

    if (
      payLoad.startedAt &&
      !payLoad.endedAt &&
      visitForHours &&
      visitForHours.status === SHIFT_STATUS.RUNNING
    ) {
      void Promise.all([
        this.actionItemService
          .evaluateGeoFenceAlert(visitForHours)
          .catch(() => undefined),
        this.actionItemService
          .evaluateRepeatedClockInGeofenceSuggestion(visitForHours)
          .catch(() => undefined),
        this.actionItemService
          .evaluateStartDeviationAlert(visitForHours)
          .catch(() => undefined),
      ]);
    } else if (payLoad.latitude && !payLoad.endedAt) {
      const updatedVisit = await this.visitRepository.findOne({
        where: { id },
        relations: ['patient'],
      });
      if (visit && visit.startedAt && !visit.endedAt) {
        void this.actionItemService
          .evaluateGeoFenceAlert(visit)
          .catch(() => undefined);
      }
      if (updatedVisit && updatedVisit.startedAt && !updatedVisit.endedAt) {
        void this.actionItemService
          .evaluateGeoFenceAlert(updatedVisit)
          .catch(() => undefined);
      }
    }

    if (payLoad.endedAt) {
      const updatedVisit = await this.visitRepository.findOne({
        where: { id },
        relations: ['patient'],
      });
      if (updatedVisit) {
        this.actionItemService
          .evaluateEndDeviationAlert(updatedVisit)
          .catch(() => undefined);
      }
    }

    const statusChanged =
      updateVisitDto.status !== undefined &&
      updateVisitDto.status !== visit.status;

    const updatedVisit = await this.visitRepository.findOne({ where: { id } });
    if (updatedVisit) {
      const changedFields = buildChangedFields(
        visit as unknown as Record<string, unknown>,
        updatedVisit as unknown as Record<string, unknown>,
        VISIT_FIELD_UPDATE_FIELDS as string[],
      );
      const hasFieldChanges = Object.keys(changedFields).length > 0;
      const triggerTypes: TriggerType[] = [TriggerType.UPDATE];
      if (statusChanged) {
        triggerTypes.push(TriggerType.STATUS_CHANGE);
      }
      if (hasFieldChanges) {
        triggerTypes.push(TriggerType.FIELD_UPDATE);
      }
      for (const tt of triggerTypes) {
        const fieldUpdateContext =
          tt === TriggerType.FIELD_UPDATE
            ? {
                previousRecord: visit as unknown as Record<string, unknown>,
                changedFields,
              }
            : {};
        void this.workflowEngine
          .evaluateEventTriggers(updatedVisit.orgId, TargetObject.VISIT, tt, {
            visit: updatedVisit,
            ...fieldUpdateContext,
          })
          .catch((err) =>
            console.error(
              `[WorkflowEngine] visit update ${tt} triggers failed`,
              err,
            ),
          );
      }

      // Emit explicit SHIFT business events alongside existing VISIT triggers
      if (statusChanged) {
        const newStatus = updatedVisit.status;
        if (newStatus === SHIFT_STATUS.RUNNING) {
          void this.workflowEngine
            .evaluateEventTriggers(
              updatedVisit.orgId,
              TargetObject.SHIFT,
              TriggerType.STARTED,
              {
                visit: updatedVisit,
                payload: {
                  visitId: updatedVisit.id,
                  dspId: updatedVisit.dspId,
                  clientId: updatedVisit.clientId,
                  startedAt: updatedVisit.startedAt,
                  endedAt: null,
                },
              },
            )
            .catch((err) =>
              console.error(
                '[WorkflowEngine] shift started trigger failed',
                err,
              ),
            );
        } else if (newStatus === SHIFT_STATUS.COMPLETED) {
          void this.workflowEngine
            .evaluateEventTriggers(
              updatedVisit.orgId,
              TargetObject.SHIFT,
              TriggerType.ENDED,
              {
                visit: updatedVisit,
                payload: {
                  visitId: updatedVisit.id,
                  dspId: updatedVisit.dspId,
                  clientId: updatedVisit.clientId,
                  startedAt: updatedVisit.startedAt,
                  endedAt: updatedVisit.endedAt,
                },
              },
            )
            .catch((err) =>
              console.error('[WorkflowEngine] shift ended trigger failed', err),
            );
        }
      }
    }

    if (updateVisitDto.shiftLogs) {
      try {
        const parsedIncoming = this.parseShiftLogs(updateVisitDto.shiftLogs);
        if (parsedIncoming.length > 0) {
          await this.visitTrackingLogRepository.delete({ shiftId: id });
          const logs = this.normalizeShiftLogs(id, parsedIncoming);
          await this.visitTrackingLogRepository.save(logs);
        }
        const allShiftLogs = (await this.visitTrackingLogRepository.find({
          where: { shiftId: id },
          order: { timestamp: 'ASC' },
        })) as unknown as ShiftLogPayload[];
        if (allShiftLogs.length > 0) {
          await this.replaceBreakIntervals(
            id,
            allShiftLogs,
            finalStatus === SHIFT_STATUS.COMPLETED,
            effectiveEndedAt,
          );
        }
      } catch (e) {
        if (e instanceof BadRequestException) throw e;
        console.error('Failed to save shift tracking logs on update', e);
      }
    }

    // When the deduction was already written with the status this only
    // rebuilds the break intervals: the visit is claimed and the ledger row
    // exists, so it returns before writing anything.
    await this.applyBillableHoursDeductionIfEligible(
      id,
      finalStatus,
      actor?.id,
      { allowHoursOverflow: forceSubmit },
    );

    // HIGH-BUG-06: a completed shift that was re-timed (or whose breaks were
    // edited) used to keep its original deduction, so a shorter shift never
    // gave hours back. Post the delta against the net ledger amount, after
    // the break intervals above have been rebuilt.
    if (
      !becomingCompleted &&
      !plannedHoursDeduction &&
      visit.status === SHIFT_STATUS.COMPLETED &&
      finalStatus === SHIFT_STATUS.COMPLETED &&
      visit.hoursSubtracted &&
      (payLoad.startedAt !== undefined ||
        payLoad.endedAt !== undefined ||
        incomingShiftLogs.length > 0)
    ) {
      try {
        await this.rebalanceHoursAfterRetime(
          id,
          actor?.id ?? visit.dspId ?? undefined,
        );
      } catch (err) {
        this.logger.error(
          `Hours delta after editing completed visit ${id} failed`,
          err,
        );
      }
    }

    // Skipped when the deduction was written with the status: the persisted
    // amount already matches, and comparing it with the pre-update amount
    // would charge the difference a second time.
    if (!mileageDeductedWithStatus) {
      await this.applyMileageDeductionIfEligible(
        id,
        finalStatus,
        actor?.id,
        this.parseMileageAmount(previousVisit.mileageAmount),
      );
    }

    const incidentConfirmed =
      updateVisitDto.incidentConfirmed === true ||
      (updateVisitDto.incidentConfirmed as unknown) === 'true';

    if (incidentConfirmed && updatedVisit?.status === SHIFT_STATUS.COMPLETED) {
      await this.incidentCreationService.raiseIncidentIfNeeded({
        visit: updatedVisit,
        orgId: updatedVisit.orgId,
        actorUserId: actor?.id ?? '',
      });
    }

    const noteFieldsTouched = (
      [
        'notes',
        'clientPresentNote',
        'followUpNote',
        'medicationReviewedNote',
        'safetyCheckNote',
      ] as const
    ).some((field) => payLoad[field] !== undefined);

    if (updatedVisit && noteFieldsTouched) {
      void this.incidentKeywordScanService.scanAndAlert({
        orgId: updatedVisit.orgId,
        visitId: updatedVisit.id,
        dspId: updatedVisit.dspId,
        clientId: updatedVisit.clientId,
        sources: [
          { source: 'Shift Notes', text: updatedVisit.notes },
          {
            source: 'Client Present Note',
            text: updatedVisit.clientPresentNote,
          },
          { source: 'Follow-Up Note', text: updatedVisit.followUpNote },
          {
            source: 'Medication Reviewed Note',
            text: updatedVisit.medicationReviewedNote,
          },
          { source: 'Safety Check Note', text: updatedVisit.safetyCheckNote },
        ],
      });
    }

    return successResponse(
      {
        id,
        status: finalStatus,
        ...(resolvedQueuePosition != null
          ? { queuePosition: resolvedQueuePosition }
          : {}),
      },
      finalStatus === SHIFT_STATUS.PENDING_CLOCKIN
        ? 'You have been placed in the queue for this client'
        : 'Shift updated successfully',
    );
  }

  async remove(id: string, actorUserId?: string) {
    const visit = await this.visitRepository.findOne({ where: { id } });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const wasActiveOrQueued =
      visit.status === SHIFT_STATUS.RUNNING ||
      visit.status === SHIFT_STATUS.PENDING_CLOCKIN;

    await this.visitRepository.update(id, {
      deletedBy: actorUserId ?? null,
    });
    await this.visitRepository.softDelete(id);

    // HIGH-BUG-06: a deleted shift gives back what it consumed and does not
    // leave its care session (2:1 staffing) open.
    await this.refundDeductionsForRemovedVisit(visit, actorUserId);
    if (visit.status === SHIFT_STATUS.RUNNING && visit.careSessionId) {
      await this.dataSource
        .transaction((txManager) =>
          this.careSessionService.onVisitEnded(txManager, visit, visit.orgId),
        )
        .catch((err) =>
          this.logger.error('Care session close after delete failed', err),
        );
    }

    if (visit.status === SHIFT_STATUS.PENDING_CLOCKIN && visit.clientId) {
      await this.dataSource
        .transaction((manager) =>
          this.renumberClientQueue(manager, visit.clientId),
        )
        .catch((err) =>
          this.logger.error('Queue renumber after delete failed', err),
        );
    }

    if (wasActiveOrQueued && visit.clientId) {
      const activatedVisits = await this.activateQueuedVisits(
        visit.clientId,
        visit.orgId,
      );
      for (const activatedVisit of activatedVisits) {
        const clientName = activatedVisit.patient
          ? `${activatedVisit.patient.firstName || ''} ${activatedVisit.patient.lastName || ''}`.trim()
          : 'your client';
        void this.notificationService
          .saveAndEmitNotification(activatedVisit.dspId, {
            event: NotificatinEvent.SHIFT_IS_RUNNING,
            title: 'Clock-in Activated',
            message: `You're now clocked in for ${clientName || 'your client'}`,
            status: NotificationStatus.UNREAD,
          })
          .catch(() => undefined);
      }
    }

    return successResponse({ id }, 'Shift deleted successfully');
  }

  /**
   * HIGH-BUG-06: refund the net hours (including per-pool rows) and the net
   * mileage a deleted visit had deducted. The refund amounts come from the
   * ledger, so a visit already refunded once nets to zero and nothing is
   * written twice.
   */
  private async refundDeductionsForRemovedVisit(
    visit: Visit,
    actorUserId?: string,
  ): Promise<void> {
    if (!visit.clientId) return;
    const month = visit.endedAt
      ? moment(visit.endedAt).utc().format('YYYY-MM')
      : undefined;

    try {
      // getNetDeductionForVisit counts deduction rows only, so hoursSubtracted
      // (cleared whenever the update path refunds) gates a second refund.
      if (visit.hoursSubtracted) {
        const hoursToRefund =
          await this.patientHoursService.getNetDeductionForVisit(visit.id);
        if (hoursToRefund > 0) {
          await this.patientHoursService.refundClockInDeduction(
            visit.clientId,
            hoursToRefund,
            visit.id,
            actorUserId,
            month,
          );
        }
        await this.patientHoursService.refundPoolDeductions(
          visit.clientId,
          visit.id,
          actorUserId,
          month,
        );
        await this.visitRepository
          .update(visit.id, { hoursSubtracted: false })
          .catch(() => undefined);
      }
    } catch (err) {
      this.logger.error(
        `Hours refund failed for deleted visit ${visit.id}`,
        err,
      );
    }

    try {
      // Mileage net already subtracts refunds, so it is safe to call always.
      const milesToRefund =
        await this.patientMilesService.getNetDeductionForVisit(visit.id);
      if (milesToRefund > 0) {
        await this.patientMilesService.refundMileageDeduction(
          visit.clientId,
          milesToRefund,
          visit.id,
          actorUserId,
          month,
        );
      }
    } catch (err) {
      this.logger.error(
        `Mileage refund failed for deleted visit ${visit.id}`,
        err,
      );
    }
  }

  private async checkProjectedOverlapAtClockIn(
    clientId: string,
    orgId: string,
    startedAt: Date,
    scheduledEndAt: Date | null | undefined,
    excludeVisitId?: string,
  ): Promise<void> {
    if (!scheduledEndAt) return;

    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: ['allowTwoToOneCare', 'allowThreeToOneCare'],
    });
    if (patient?.allowTwoToOneCare || patient?.allowThreeToOneCare) return;

    const overlapCount = await this.visitRepository
      .createQueryBuilder('visit')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.clientId = :clientId', { clientId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status != :cancelledStatus', {
        cancelledStatus: SHIFT_STATUS.CANCELLED,
      })
      .andWhere('visit.startedAt IS NOT NULL')
      .andWhere('visit.endedAt IS NOT NULL')
      .andWhere('visit.startedAt < :projectedEnd', {
        projectedEnd: scheduledEndAt,
      })
      .andWhere('visit.endedAt > :startedAt', { startedAt })
      .andWhere(
        excludeVisitId ? 'visit.id != :excludeVisitId' : '1=1',
        excludeVisitId ? { excludeVisitId } : {},
      )
      .getCount();

    if (overlapCount >= 1) {
      throw new BadRequestException(
        'Cannot start shift — projected times overlap with an existing shift for this client. Please adjust the scheduled end time.',
      );
    }
  }

  private async checkClientTimeOverlap(
    clientId: string,
    orgId: string,
    startedAt: Date,
    endedAt: Date,
    excludeVisitId?: string,
  ): Promise<{ hasOverlap: boolean; overlapCount: number }> {
    // Same cap as clock-in, including 3:1. Never hard-block DSP clock-out here —
    // soft-flag when concurrent peer shifts meet or exceed the cap.
    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: ['id', 'allowTwoToOneCare', 'allowThreeToOneCare'],
    });
    const maxSlots = maxConcurrentSlotsForClient(patient);

    const overlapQuery = this.visitRepository
      .createQueryBuilder('visit')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.clientId = :clientId', { clientId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status != :cancelledStatus', {
        cancelledStatus: SHIFT_STATUS.CANCELLED,
      })
      .andWhere('visit.startedAt IS NOT NULL')
      .andWhere('visit.endedAt IS NOT NULL')
      .andWhere('visit.startedAt < :endedAt', { endedAt })
      .andWhere('visit.endedAt > :startedAt', { startedAt });

    if (excludeVisitId) {
      overlapQuery.andWhere('visit.id != :excludeVisitId', { excludeVisitId });
    }

    const overlapCount = await overlapQuery.getCount();
    const { hasOverlap } = evaluateClientTimeOverlap(overlapCount, maxSlots);
    return { hasOverlap, overlapCount };
  }

  private async notifyOverlapToAdminsAndDsp(
    orgId: string,
    dspId: string | null,
    clientId: string,
  ): Promise<void> {
    const adminUsers = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('role.slug IN (:...slugs)', {
        slugs: [Roles.ADMIN, Roles.SUPERADMIN],
      })
      .getMany();

    const client = await this.patientRepository.findOne({
      where: { id: clientId },
      select: ['firstName', 'lastName'],
    });
    const clientName =
      `${client?.firstName || ''} ${client?.lastName || ''}`.trim() ||
      'a client';
    const message = `A shift for ${clientName} has overlapping times with another shift (client staffing limit exceeded).`;

    const adminPayloads = adminUsers.map((user) => ({
      userId: user.id,
      event: NotificatinEvent.SHIFT_TIME_OVERLAP,
      title: 'Shift Time Overlap',
      message,
      status: NotificationStatus.UNREAD,
    }));

    if (adminPayloads.length > 0) {
      await this.notificationService.saveAndEmitBulkNotifications(
        adminPayloads,
      );
    }

    if (dspId) {
      await this.notificationService.saveAndEmitNotification(dspId, {
        event: NotificatinEvent.SHIFT_TIME_OVERLAP,
        title: 'Shift Time Overlap',
        message: `Your shift for ${clientName} has been flagged for overlapping times.`,
      });
    }
  }

  private parseShiftLogs(
    shiftLogs?: string | ShiftLogPayload[],
  ): ShiftLogPayload[] {
    if (!shiftLogs) return [];
    if (Array.isArray(shiftLogs)) return shiftLogs;
    try {
      const parsed: unknown = JSON.parse(shiftLogs);
      if (!Array.isArray(parsed)) return [];
      return parsed as ShiftLogPayload[];
    } catch {
      throw new BadRequestException('Invalid shift log payload.');
    }
  }

  private normalizeShiftLogs(
    visitId: string,
    shiftLogs: ShiftLogPayload[],
  ): Partial<VisitTrackingLog>[] {
    const seenClientRequestIds = new Set<string>();
    return shiftLogs
      .filter((log) => log.status && log.timestamp)
      .map((log) => {
        // Keep the offline event id once per visit (unique index) so a later
        // replay of the same queued break event is answered as a duplicate.
        let clientRequestId: string | null = null;
        if (
          isUuidSegment(log.clientRequestId) &&
          !seenClientRequestIds.has(log.clientRequestId)
        ) {
          clientRequestId = log.clientRequestId;
          seenClientRequestIds.add(clientRequestId);
        }
        return {
          shiftId: visitId,
          latitude: log.latitude != null ? String(log.latitude) : undefined,
          longitude: log.longitude != null ? String(log.longitude) : undefined,
          ipAddress: log.ipAddress ?? undefined,
          status: String(log.status),
          timestamp: this.sanitizeDate(log.timestamp) as Date,
          clientRequestId,
        };
      });
  }

  private buildBreakIntervals(
    visitId: string,
    shiftLogs: ShiftLogPayload[],
    requireClosedIntervals: boolean,
    closeOpenAdminAt?: Date | string | null,
  ): Partial<VisitBreakInterval>[] {
    const sortedLogs = [...shiftLogs]
      .filter((log) => log.status && log.timestamp)
      .sort(
        (a, b) =>
          new Date(a.timestamp as string | Date).getTime() -
          new Date(b.timestamp as string | Date).getTime(),
      );
    const intervals: Partial<VisitBreakInterval>[] = [];
    let activeLunch: ShiftLogPayload | null = null;
    let activeBreak: ShiftLogPayload | null = null;
    let activeAdmin: ShiftLogPayload | null = null;

    for (const log of sortedLogs) {
      switch (log.status) {
        case SHIFT_LOG_STATE.LUNCH_START:
          if (activeLunch) {
            throw new BadRequestException(
              'End the active lunch before starting another lunch.',
            );
          }
          activeLunch = log;
          break;
        case SHIFT_LOG_STATE.LUNCH_END:
          if (!activeLunch) {
            throw new BadRequestException(
              'Lunch must be started before ending.',
            );
          }
          intervals.push(
            this.createBreakInterval(
              visitId,
              VisitBreakType.LUNCH,
              activeLunch,
              log,
            ),
          );
          activeLunch = null;
          break;
        case SHIFT_LOG_STATE.BREAK_START:
          if (activeBreak) {
            throw new BadRequestException(
              'End the active break before starting another break.',
            );
          }
          activeBreak = log;
          break;
        case SHIFT_LOG_STATE.BREAK_END:
          if (!activeBreak) {
            throw new BadRequestException(
              'Break must be started before ending.',
            );
          }
          intervals.push(
            this.createBreakInterval(
              visitId,
              VisitBreakType.BREAK,
              activeBreak,
              log,
            ),
          );
          activeBreak = null;
          break;
        case SHIFT_LOG_STATE.ADMIN_START:
          if (activeAdmin) {
            throw new BadRequestException(
              'End Admin time before starting another Admin clock.',
            );
          }
          activeAdmin = log;
          break;
        case SHIFT_LOG_STATE.ADMIN_END:
          if (!activeAdmin) {
            throw new BadRequestException(
              'Admin time must be started before ending.',
            );
          }
          intervals.push(
            this.createBreakInterval(
              visitId,
              VisitBreakType.ADMIN,
              activeAdmin,
              log,
            ),
          );
          activeAdmin = null;
          break;
      }
    }

    if (requireClosedIntervals && (activeLunch || activeBreak)) {
      throw new BadRequestException(
        'End the active lunch or break before ending the shift.',
      );
    }

    if (requireClosedIntervals && activeAdmin) {
      const closedAt =
        closeOpenAdminAt ??
        [...sortedLogs]
          .reverse()
          .find(
            (log) =>
              log.status === SHIFT_LOG_STATE.END ||
              log.status === SHIFT_LOG_STATE.SUBMITTED,
          )?.timestamp ??
        new Date();
      intervals.push(
        this.createBreakInterval(visitId, VisitBreakType.ADMIN, activeAdmin, {
          ...activeAdmin,
          timestamp: closedAt,
        }),
      );
    }

    return intervals;
  }

  private createBreakInterval(
    visitId: string,
    type: VisitBreakType,
    startLog: ShiftLogPayload,
    endLog: ShiftLogPayload,
  ): Partial<VisitBreakInterval> {
    const startedAt = this.sanitizeDate(startLog.timestamp) as Date;
    let endedAt = this.sanitizeDate(endLog.timestamp) as Date;
    if (!startedAt || !endedAt) {
      throw new BadRequestException(
        `${type} start and end times are required.`,
      );
    }
    // Sub-second toggles can land on equal timestamps; persist a 1s floor.
    if (new Date(startedAt).getTime() >= new Date(endedAt).getTime()) {
      endedAt = new Date(new Date(startedAt).getTime() + 1000);
    }

    return {
      visitId,
      type,
      startedAt,
      endedAt,
      startLatitude:
        startLog.latitude != null ? String(startLog.latitude) : null,
      startLongitude:
        startLog.longitude != null ? String(startLog.longitude) : null,
      endLatitude: endLog.latitude != null ? String(endLog.latitude) : null,
      endLongitude: endLog.longitude != null ? String(endLog.longitude) : null,
      startIpAddress: startLog.ipAddress ?? null,
      endIpAddress: endLog.ipAddress ?? null,
    };
  }

  private async replaceBreakIntervals(
    visitId: string,
    shiftLogs: ShiftLogPayload[],
    requireClosedIntervals: boolean,
    closeOpenAdminAt?: Date | string | null,
  ): Promise<void> {
    const intervals = this.buildBreakIntervals(
      visitId,
      shiftLogs,
      requireClosedIntervals,
      closeOpenAdminAt,
    );
    await this.visitBreakIntervalRepository.delete({ visitId });
    if (intervals.length > 0) {
      await this.visitBreakIntervalRepository.save(intervals);
    }
  }

  private attachBreakSummary<T extends Visit | null>(visit: T): T {
    if (!visit) return visit;
    const intervals = visit.breakIntervals ?? [];
    const sumByType = (type: VisitBreakType) =>
      intervals
        .filter((interval) => interval.type === type)
        .reduce((total, interval) => {
          const start = new Date(interval.startedAt).getTime();
          const end = new Date(interval.endedAt).getTime();
          return total + Math.max(0, Math.floor((end - start) / 1000));
        }, 0);

    Object.assign(visit, {
      lunchDurationSeconds: sumByType(VisitBreakType.LUNCH),
      breakDurationSeconds: sumByType(VisitBreakType.BREAK),
      adminDurationSeconds: sumByType(VisitBreakType.ADMIN),
      lunchCount: intervals.filter(
        (interval) => interval.type === VisitBreakType.LUNCH,
      ).length,
      breakCount: intervals.filter(
        (interval) => interval.type === VisitBreakType.BREAK,
      ).length,
      adminCount: intervals.filter(
        (interval) => interval.type === VisitBreakType.ADMIN,
      ).length,
    });

    return visit;
  }

  private sanitizeVisitForRole<T extends Visit | null>(
    visit: T,
    user?: AuthTokenPayload,
  ): T {
    if (!visit || user?.role !== Roles.DSP)
      return this.attachBreakSummary(visit);

    const sanitized = this.attachBreakSummary(visit);
    delete (sanitized as Partial<Visit>).latitude;
    delete (sanitized as Partial<Visit>).longitude;
    delete (sanitized as Partial<Visit>).gpsAccuracy;
    sanitized.shiftLogHistory = sanitized.shiftLogHistory?.map((log) => {
      const safeLog = { ...log } as Partial<VisitTrackingLog>;
      delete safeLog.latitude;
      delete safeLog.longitude;
      delete safeLog.ipAddress;
      return safeLog as VisitTrackingLog;
    });
    sanitized.breakIntervals = sanitized.breakIntervals?.map((interval) => ({
      ...interval,
      startLatitude: null,
      startLongitude: null,
      endLatitude: null,
      endLongitude: null,
      startIpAddress: null,
      endIpAddress: null,
    }));

    return sanitized;
  }

  private sanitizeDate(date: any): Date | string | null {
    if (!date) return null;
    if (
      typeof date === 'string' &&
      (date.includes('NaN') || !moment(date).isValid())
    ) {
      return null;
    }
    if (typeof date === 'string' || date instanceof Date) {
      return date;
    }
    return null;
  }

  private toDateOnly(value: unknown): Date | null {
    if (!value) return null;
    const parsed = moment(value);
    if (!parsed.isValid()) return null;
    return parsed.startOf('day').toDate();
  }

  private deriveDateOfServiceFromScheduledStart(
    scheduledStartAt: unknown,
  ): Date | null {
    const sanitized = this.sanitizeDate(scheduledStartAt);
    if (!sanitized) return null;
    return this.toDateOnly(sanitized);
  }

  private isDateOfServiceOnlyUpdate(updateVisitDto: UpdateVisitDto): boolean {
    const touchedFields = Object.entries(updateVisitDto).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    );
    return (
      touchedFields.length === 1 && touchedFields[0][0] === 'dateOfService'
    );
  }

  private assertAdminTimeReasonIfRequired(visit: {
    status?: string;
    isAdminOnly?: boolean | null;
    adminTimeReason?: string | null;
    shiftLogs?: ShiftLogPayload[];
    intervalTypes?: Array<string | undefined | null>;
  }): void {
    if (visit.status !== SHIFT_STATUS.COMPLETED) return;
    if (
      !hasAdminTime({
        isAdminOnly: visit.isAdminOnly,
        intervalTypes: visit.intervalTypes,
        shiftLogStatuses: visit.shiftLogs?.map((log) => log.status),
      })
    ) {
      return;
    }
    if (isAdminTimeReasonMissing(visit.adminTimeReason)) {
      throw new BadRequestException('Reason for Admin time is required.');
    }
  }

  private assertCompletedVisitNotes(visit: Record<string, unknown>): void {
    if (visit.status !== SHIFT_STATUS.COMPLETED) return;

    if (!this.hasText(visit.notes)) {
      throw new BadRequestException(
        'Notes are required before ending the shift.',
      );
    }

    const checklistNotes = [
      {
        checkedField: 'clientPresent',
        noteField: 'clientPresentNote',
        label: 'Client Present',
      },
      {
        checkedField: 'medicationReviewed',
        noteField: 'medicationReviewedNote',
        label: 'Medication Reviewed',
      },
      {
        checkedField: 'followUp',
        noteField: 'followUpNote',
        label: 'Follow Up Required',
      },
      {
        checkedField: 'safetyCheck',
        noteField: 'safetyCheckNote',
        label: 'Safety Check Complete',
      },
    ];

    for (const item of checklistNotes) {
      if (
        this.isTruthyBoolean(visit[item.checkedField]) &&
        !this.hasText(visit[item.noteField])
      ) {
        throw new BadRequestException(`${item.label} note is required.`);
      }
    }
  }

  private isTruthyBoolean(value: unknown): boolean {
    return value === true || value === 'true';
  }

  private hasValidGeo(latitude: unknown, longitude: unknown): boolean {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat === 0 || lng === 0) return false;
    return true;
  }

  /**
   * MED-BUG-28: once a visit has clock-in coordinates, later writes (clock-out
   * sync, edits) must not replace them; clock-out GPS lives on the END
   * tracking log. Returns the coordinates to persist.
   */
  private preserveClockInGeo(
    existing: Pick<Visit, 'latitude' | 'longitude' | 'gpsAccuracy'> | null,
    incoming: {
      latitude?: number | null;
      longitude?: number | null;
      gpsAccuracy?: number | null;
    },
  ): { latitude: number; longitude: number; gpsAccuracy: number } {
    if (existing && this.hasValidGeo(existing.latitude, existing.longitude)) {
      return {
        latitude: existing.latitude,
        longitude: existing.longitude,
        gpsAccuracy: existing.gpsAccuracy,
      };
    }
    return {
      latitude: incoming.latitude as number,
      longitude: incoming.longitude as number,
      gpsAccuracy: incoming.gpsAccuracy as number,
    };
  }

  private formatGeo(latitude: unknown, longitude: unknown): string {
    if (!this.hasValidGeo(latitude, longitude)) return 'N/A';
    return `${Number(latitude).toFixed(6)}, ${Number(longitude).toFixed(6)}`;
  }

  private getGeoInOut(visit: Visit): { geoIn: string; geoOut: string } {
    // Same resolution as the billing readiness check, so the Geo In / Geo Out
    // columns and the billing status always agree.
    const { geoIn, geoOut } = resolveGeoInOut(visit);
    return {
      geoIn: geoIn ? this.formatGeo(geoIn.latitude, geoIn.longitude) : 'N/A',
      geoOut: geoOut
        ? this.formatGeo(geoOut.latitude, geoOut.longitude)
        : 'N/A',
    };
  }

  private formatTotalTime(visit: Visit): string {
    if (!visit.startedAt || !visit.endedAt) return 'N/A';
    const started = new Date(visit.startedAt).getTime();
    const ended = new Date(visit.endedAt).getTime();
    const totalMinutes = Math.max(0, Math.round((ended - started) / 60000));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
  }

  private mapVisitToBillingReportRow(
    visit: Visit,
    exportHistoryMap: Map<string, Date[]>,
    flags: BillingReadinessIssue[],
  ): BillingReportRow {
    const history = exportHistoryMap.get(visit.id) ?? [];
    const { geoIn, geoOut } = this.getGeoInOut(visit);
    return {
      visitId: visit.id,
      dspName:
        `${visit.dsp?.firstName || ''} ${visit.dsp?.lastName || ''}`.trim() ||
        'N/A',
      clientName:
        `${visit.patient?.firstName || ''} ${visit.patient?.lastName || ''}`.trim() ||
        'N/A',
      shiftStartDate: visit.startedAt ?? null,
      geoIn,
      geoOut,
      clockInTime: visit.startedAt ?? null,
      clockOutTime: visit.endedAt ?? null,
      totalTime: this.formatTotalTime(visit),
      notes: visit.notes?.trim() || 'N/A',
      readyToBill: flags.length === 0,
      billingStatus: billingStatusLabel(flags),
      flags,
      exportCount: history.length,
      lastExportedAt: history[0] ?? null,
      previouslyExported: history.length > 0,
    };
  }

  private assertBillingActorIsNotVisitDsp(
    visit: Pick<Visit, 'dspId'>,
    actorUserId?: string,
  ): void {
    if (actorUserId && visit.dspId === actorUserId) {
      throw new ForbiddenException(
        'You cannot approve or reject your own shift.',
      );
    }
  }

  /**
   * Billing readiness for one visit: the shared validator plus the pending
   * clock-out change lookup. Approval and both exports call this.
   */
  private async getVisitBillingReadinessIssues(
    visit: Visit,
    options?: { requireApproved?: boolean },
  ): Promise<BillingReadinessIssue[]> {
    const pending = await this.getPendingClockoutChangeVisitIds([visit.id]);
    return getBillingReadinessIssues(visit, {
      requireApproved: options?.requireApproved,
      hasPendingClockoutChange: pending.has(visit.id),
    });
  }

  private async getPendingClockoutChangeVisitIds(
    visitIds: string[],
  ): Promise<Set<string>> {
    if (visitIds.length === 0) return new Set();
    const rows = await this.timeCardAdjustmentRequestRepository.find({
      where: {
        visitId: In(visitIds),
        status: TimeCardAdjustmentStatus.PENDING,
        requestSource: TimeCardAdjustmentRequestSource.CLOCK_OUT,
      },
      select: { id: true, visitId: true },
    });
    return new Set((rows ?? []).map((row) => row.visitId));
  }

  /**
   * Clock-in must carry geo in; clock-out must carry geo out and shift notes
   * of at least 60 characters. Admin manual time entry and admin-only shifts
   * are not forced here: they are flagged at approval/billing instead.
   */
  private assertShiftCaptureRequirements(params: {
    phase: 'clockIn' | 'clockOut';
    latitude?: unknown;
    longitude?: unknown;
    /** Clock-in coordinates already stored on the visit. */
    existingLatitude?: unknown;
    existingLongitude?: unknown;
    shiftLogs?: ShiftLogPayload[];
    notes?: unknown;
    exempt?: boolean;
  }): void {
    if (params.exempt) return;
    const logs = params.shiftLogs ?? [];
    const startLog = logs.find((log) => log.status === SHIFT_LOG_STATE.START);
    const endLog = [...logs]
      .reverse()
      .find(
        (log) =>
          log.status === SHIFT_LOG_STATE.END ||
          log.status === SHIFT_LOG_STATE.SUBMITTED,
      );

    const hasGeoIn =
      hasValidBillingGeo(params.latitude, params.longitude) ||
      hasValidBillingGeo(params.existingLatitude, params.existingLongitude) ||
      hasValidBillingGeo(startLog?.latitude, startLog?.longitude);

    const reasons: string[] = [];
    // Geo in is enforced at clock-in. At clock-out it is not re-checked, so a
    // shift started before this rule cannot trap the DSP; approval and billing
    // still flag it.
    if (params.phase === 'clockIn' && !hasGeoIn) {
      reasons.push('Geo in location (latitude and longitude) is required.');
    }

    if (params.phase === 'clockOut') {
      // Geo out is the END/SUBMITTED log; the visit coordinates (captured at
      // clock-in, or sent with clock-out) are the same fallback the report uses.
      const hasGeoOut =
        hasValidBillingGeo(endLog?.latitude, endLog?.longitude) ||
        hasValidBillingGeo(params.latitude, params.longitude) ||
        hasValidBillingGeo(params.existingLatitude, params.existingLongitude);
      if (!hasGeoOut) {
        reasons.push('Geo out location (latitude and longitude) is required.');
      }
      if (!hasRequiredShiftNotes(params.notes)) {
        reasons.push(shiftNotesTooShortMessage(params.notes));
      }
    }

    if (reasons.length > 0) {
      throw new BadRequestException(
        `${params.phase === 'clockIn' ? 'Cannot clock in' : 'Cannot clock out'}: ${reasons.join(' ')}`,
      );
    }
  }

  private hasText(value: unknown): boolean {
    return typeof value === 'string' && value.trim().length > 0;
  }

  private parseMileageAmount(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }
    return parsed;
  }

  private async applyMileageFieldsToPayload(
    updateVisitDto: UpdateVisitDto,
    visit: Visit,
    payLoad: Record<string, unknown>,
    clientId: string,
    becomingCompleted: boolean,
  ): Promise<void> {
    const hasMileageInput =
      updateVisitDto.mileageAmount !== undefined ||
      updateVisitDto.mileageDestinations !== undefined ||
      updateVisitDto.mileageSupportedNeed !== undefined;

    if (!hasMileageInput) {
      // Mileage saved earlier in the shift still needs review once the shift
      // completes, even when the clock-out request omits the mileage fields.
      if (
        becomingCompleted &&
        this.parseMileageAmount(visit.mileageAmount) != null &&
        visit.mileageReviewStatus == null
      ) {
        payLoad.mileageAmount = this.parseMileageAmount(visit.mileageAmount);
        payLoad.mileageReviewStatus = MileageReviewStatus.PENDING;
      }
      return;
    }

    if (
      visit.mileageReviewStatus === MileageReviewStatus.APPROVED ||
      visit.mileageReviewStatus === MileageReviewStatus.REJECTED
    ) {
      delete payLoad.mileageAmount;
      delete payLoad.mileageDestinations;
      delete payLoad.mileageSupportedNeed;
      delete payLoad.mileageReviewStatus;
      return;
    }

    const patient = await this.patientRepository.findOne({
      where: { id: clientId },
      select: ['id', 'mileageAllowed'],
    });

    const mileageAmount =
      updateVisitDto.mileageAmount !== undefined
        ? this.parseMileageAmount(updateVisitDto.mileageAmount)
        : this.parseMileageAmount(payLoad.mileageAmount);

    if (mileageAmount == null) {
      payLoad.mileageAmount = null;
      payLoad.mileageDestinations = null;
      payLoad.mileageSupportedNeed = null;
      payLoad.mileageReviewStatus = null;
      return;
    }

    if (!patient?.mileageAllowed) {
      throw new BadRequestException('Mileage is not allowed for this client.');
    }

    const destinations =
      updateVisitDto.mileageDestinations !== undefined
        ? String(updateVisitDto.mileageDestinations ?? '').trim()
        : String(payLoad.mileageDestinations ?? '').trim();
    const supportedNeed =
      updateVisitDto.mileageSupportedNeed !== undefined
        ? String(updateVisitDto.mileageSupportedNeed ?? '').trim()
        : String(payLoad.mileageSupportedNeed ?? '').trim();

    if (!destinations || !supportedNeed) {
      throw new BadRequestException(
        'Mileage destinations and supported need are required when mileage is entered.',
      );
    }

    payLoad.mileageAmount = mileageAmount;
    payLoad.mileageDestinations = destinations;
    payLoad.mileageSupportedNeed = supportedNeed;

    if (becomingCompleted || visit.status === SHIFT_STATUS.COMPLETED) {
      payLoad.mileageReviewStatus = MileageReviewStatus.PENDING;
    }
  }

  private async transformVisit(visit: Visit): Promise<Visit> {
    if (visit.filePaths && visit.filePaths.length > 0) {
      visit.filePaths = await this.mediaUpload.resolveDisplayUrls(
        visit.filePaths,
      );
    }
    return visit;
  }

  async findRunningShifts() {
    return this.visitRepository.find({
      where: { status: SHIFT_STATUS.RUNNING, endedAt: IsNull() },
      relations: ['patient'],
      select: [
        'id',
        'startedAt',
        'endedAt',
        'dspId',
        'clientId',
        'runningAlertCount',
        'patient',
      ],
    });
  }

  @Cron('*/1 * * * *')
  async handleShiftAlertsCron() {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.SHIFT_ALERTS,
      () => this.handleShiftAlerts(),
    );
  }

  async handleShiftAlerts() {
    const runningShifts = await this.findRunningShifts();
    const now = Date.now();

    const shiftsToNotify = runningShifts.filter((shift) => {
      const elapsedMinutes = Math.floor(
        (now - shift.startedAt.getTime()) / 60000,
      );
      return shouldFireLongShiftAlert(elapsedMinutes, shift.runningAlertCount);
    });

    if (shiftsToNotify.length === 0) return;

    for (const shift of shiftsToNotify) {
      try {
        await this.actionItemService.createLongShiftClockOutAlert(shift.id);
      } catch (err) {
        this.logger.error(
          `createLongShiftClockOutAlert failed for visit ${shift.id}: ${err}`,
        );
      }
    }

    const notificationPayloads = shiftsToNotify.map((shift) => {
      const { firstName, lastName } = shift.patient;
      const elapsedMinutes = Math.floor(
        (now - shift.startedAt.getTime()) / 60000,
      );
      const clientName = `${firstName || ''} ${lastName || ''}`.trim();
      return {
        userId: shift.dspId,
        event: NotificatinEvent.LONG_SHIFT_CLOCK_OUT,
        title: 'Long Shift — Please Clock Out',
        message: buildLongShiftClockOutMessage(clientName, elapsedMinutes),
        status: NotificationStatus.UNREAD,
      };
    });

    await this.visitRepository.update(
      { id: In(shiftsToNotify.map((shift) => shift.id)) },
      { runningAlertCount: () => 'running_alert_count + 1' },
    );

    await this.notificationService.saveAndEmitBulkNotifications(
      notificationPayloads,
    );
  }

  async markClockOutReminderSent(
    visitId: string,
    dspId: string,
    reason: 'geofence' | 'hours' = 'hours',
  ) {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId, dspId },
      select: ['id', 'clockOutReminderSentAt'],
    });
    if (!visit) {
      throw new NotFoundException('Visit not found');
    }
    if (visit.clockOutReminderSentAt) {
      return { alreadySent: true };
    }

    await this.visitRepository.update(visitId, {
      clockOutReminderSentAt: new Date(),
    });

    await this.actionItemService.createClockOutReminderAlert(visitId, reason);

    return { alreadySent: false };
  }

  /**
   * DSP GPS ping during a running shift. Evaluates the client safe-zone net
   * without changing the visit's clock-in coordinates.
   */
  async checkSafeZoneLocation(
    visitId: string,
    dspId: string,
    latitude: number,
    longitude: number,
  ): Promise<{ evaluated: boolean }> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
      relations: ['patient', 'dsp'],
    });
    if (!visit) {
      throw new NotFoundException('Visit not found');
    }
    if (!visit.dspId || visit.dspId !== dspId) {
      throw new ForbiddenException('Not your shift.');
    }
    if (
      !visit.startedAt ||
      visit.endedAt ||
      visit.status !== SHIFT_STATUS.RUNNING
    ) {
      return { evaluated: false };
    }

    await this.actionItemService.evaluateGeoFenceAlert(visit, {
      latitude,
      longitude,
    });
    return { evaluated: true };
  }

  /**
   * Self-healing cron: finds completed visits where billable-hours deduction
   * was never applied (e.g. due to a crash or transient failure) and
   * retroactively reconciles them.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async reconcileStuckHoursDeductionsCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.STUCK_HOURS_RECONCILE,
      () => this.reconcileStuckHoursDeductions(),
    );
  }

  async reconcileStuckHoursDeductions(): Promise<void> {
    const BATCH_SIZE = 50;

    const stuckQuery = (previouslySkipped: boolean, take: number) => {
      const query = this.visitRepository
        .createQueryBuilder('visit')
        .where('visit.status = :status', { status: SHIFT_STATUS.COMPLETED })
        .andWhere('visit.endedAt IS NOT NULL')
        .andWhere('visit.hoursSubtracted = false')
        .andWhere('visit.deletedAt IS NULL')
        .andWhere(
          previouslySkipped
            ? 'visit.hoursReconcileSkipReason IS NOT NULL'
            : 'visit.hoursReconcileSkipReason IS NULL',
        );
      // MED-BUG-03: failures are paged by when they were last attempted, so
      // every failed visit gets its turn instead of the same 50 forever.
      if (previouslySkipped) {
        query
          .orderBy('visit.lastReconcileAttemptAt', 'ASC', 'NULLS FIRST')
          .addOrderBy('visit.endedAt', 'ASC');
      } else {
        query.orderBy('visit.endedAt', 'ASC');
      }
      return query.take(take).getMany();
    };

    // Visits that already failed go last, so one permanently-failing visit
    // cannot occupy a batch slot ahead of visits that have never been tried.
    // They are still retried whenever there is room, which matters because the
    // usual cause is a balance the client can top up later.
    const stuckVisits = await stuckQuery(false, BATCH_SIZE);
    if (stuckVisits.length < BATCH_SIZE) {
      stuckVisits.push(
        ...(await stuckQuery(true, BATCH_SIZE - stuckVisits.length)),
      );
    }

    if (stuckVisits.length === 0) return;

    this.logger.log(
      `[reconcileStuckHours] Found ${stuckVisits.length} stuck visit(s), reconciling...`,
    );

    let reconciled = 0;
    for (const visit of stuckVisits) {
      const attemptedAt = new Date();
      try {
        // MED-BUG-03: "already deducted" is decided from the net ledger sum.
        // A deduction that was later refunded nets to zero and must be
        // deducted again, not marked as done.
        const alreadyDeducted =
          await this.patientHoursService.hasNetClockInDeductionForVisit(
            visit.id,
          );
        if (alreadyDeducted) {
          await this.visitRepository.update(visit.id, {
            hoursSubtracted: true,
            hoursReconcileSkipReason: null,
            lastReconcileAttemptAt: attemptedAt,
          });
          reconciled++;
          continue;
        }

        await this.applyBillableHoursDeductionIfEligible(
          visit.id,
          SHIFT_STATUS.COMPLETED,
        );

        // A zero-hour or admin-only visit returns without deducting. It used
        // to count as reconciled while staying in the batch forever; record
        // why so it is paged behind visits that can still succeed.
        const after = await this.visitRepository.findOne({
          where: { id: visit.id },
          select: ['id', 'hoursSubtracted'],
        });
        if (after?.hoursSubtracted) {
          await this.visitRepository.update(visit.id, {
            hoursReconcileSkipReason: null,
            lastReconcileAttemptAt: attemptedAt,
          });
          reconciled++;
        } else {
          await this.visitRepository.update(visit.id, {
            hoursReconcileSkipReason: RECONCILE_SKIP_NO_BILLABLE_HOURS,
            lastReconcileAttemptAt: attemptedAt,
          });
        }
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : String(error ?? 'unknown');
        this.logger.warn(
          `[reconcileStuckHours] Failed for visit ${visit.id}: ${reason}`,
        );
        // Recorded rather than rethrown: the rest of the batch must still run.
        await this.visitRepository
          .update(visit.id, {
            hoursReconcileSkipReason: reason.slice(0, 500),
            lastReconcileAttemptAt: attemptedAt,
          })
          .catch(() => undefined);
      }
    }

    this.logger.log(
      `[reconcileStuckHours] Reconciled ${reconciled}/${stuckVisits.length} visit(s)`,
    );

    await this.resolveStaleRunningVisits();
  }

  /**
   * Auto-cancels visits that have been RUNNING for more than 48 hours.
   * Called from the hourly reconciliation cron.
   */
  async resolveStaleRunningVisits(): Promise<void> {
    const STALE_THRESHOLD_HOURS = 48;
    const BATCH_SIZE = 50;

    const staleVisits = await this.visitRepository
      .createQueryBuilder('visit')
      .where('visit.status = :status', { status: SHIFT_STATUS.RUNNING })
      .andWhere('visit.endedAt IS NULL')
      .andWhere('visit.deletedAt IS NULL')
      .andWhere(
        `visit.startedAt < NOW() - INTERVAL '${STALE_THRESHOLD_HOURS} hours'`,
      )
      .take(BATCH_SIZE)
      .getMany();

    if (staleVisits.length === 0) return;

    this.logger.log(
      `[resolveStaleRunningVisits] Found ${staleVisits.length} stale visit(s) exceeding ${STALE_THRESHOLD_HOURS}h, auto-cancelling...`,
    );

    const now = new Date();

    for (const visit of staleVisits) {
      try {
        // Alert while still RUNNING — createLongShiftClockOutAlert skips ended visits.
        await this.actionItemService.createLongShiftClockOutAlert(visit.id);

        const existingNotes = visit.notes ? `${visit.notes}\n` : '';
        await this.visitRepository.update(visit.id, {
          status: SHIFT_STATUS.CANCELLED,
          endedAt: now,
          notes: `${existingNotes}Auto-cancelled: shift exceeded ${STALE_THRESHOLD_HOURS} hours without activity`,
        });

        if (visit.careSessionId) {
          await this.careSessionService.closeSessionIfNoRunningVisits(
            visit.careSessionId,
            visit.id,
          );
        }
      } catch (err) {
        this.logger.warn(
          `[resolveStaleRunningVisits] Failed for visit ${visit.id}: ${err}`,
        );
      }
    }

    this.logger.log(
      `[resolveStaleRunningVisits] Processed ${staleVisits.length} stale visit(s)`,
    );
  }

  async applyTimeCardAdjustmentUpdate(
    visitId: string,
    updates: Partial<
      Pick<
        Visit,
        | 'startedAt'
        | 'endedAt'
        | 'notes'
        | 'latitude'
        | 'longitude'
        | 'gpsAccuracy'
      >
    >,
    actorUserId: string,
  ) {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const payload: Partial<
      Pick<
        Visit,
        | 'updatedBy'
        | 'startedAt'
        | 'endedAt'
        | 'notes'
        | 'latitude'
        | 'longitude'
        | 'gpsAccuracy'
      >
    > = {
      updatedBy: actorUserId,
    };

    if (updates.startedAt !== undefined) {
      payload.startedAt = this.sanitizeDate(updates.startedAt) as Date;
    }
    if (updates.endedAt !== undefined) {
      payload.endedAt = this.sanitizeDate(updates.endedAt) as Date;
    }
    if (updates.notes !== undefined) {
      payload.notes = updates.notes;
    }
    // Preserve clock-in coordinates; end GPS is stored on END tracking logs.
    if (!this.hasValidGeo(visit.latitude, visit.longitude)) {
      if (updates.latitude !== undefined) {
        payload.latitude = updates.latitude;
      }
      if (updates.longitude !== undefined) {
        payload.longitude = updates.longitude;
      }
      if (updates.gpsAccuracy !== undefined) {
        payload.gpsAccuracy = updates.gpsAccuracy;
      }
    }

    // HIGH-BUG-06: approved time-card changes must not save an inverted shift.
    assertEndAfterStart(
      payload.startedAt !== undefined ? payload.startedAt : visit.startedAt,
      payload.endedAt !== undefined ? payload.endedAt : visit.endedAt,
    );

    await this.visitRepository.update({ id: visitId }, payload);

    // HIGH-BUG-06: approving a time card used to write the new times without
    // recomputing hours. Post the delta against the net ledger amount.
    if (payload.startedAt !== undefined || payload.endedAt !== undefined) {
      try {
        await this.rebalanceHoursAfterRetime(visitId, actorUserId);
      } catch (err) {
        this.logger.error(
          `Hours delta after time-card adjustment of visit ${visitId} failed`,
          err,
        );
      }
    }
    return this.visitRepository.findOne({ where: { id: visitId } });
  }
}
