import { SHIFT_STATUS } from '@common/constants';
import { MileageReviewStatus } from './entities/visit.entity';

/** Minimum length (trimmed) of the shift notes before a shift can be billed. */
export const MIN_SHIFT_NOTES_LENGTH = 60;

export const BILLING_READINESS_CODES = {
  NOT_APPROVED: 'NOT_APPROVED',
  MISSING_CLOCK_IN: 'MISSING_CLOCK_IN',
  MISSING_CLOCK_OUT: 'MISSING_CLOCK_OUT',
  MISSING_GEO_IN: 'MISSING_GEO_IN',
  MISSING_GEO_OUT: 'MISSING_GEO_OUT',
  NOTES_TOO_SHORT: 'NOTES_TOO_SHORT',
  MILEAGE_REVIEW_PENDING: 'MILEAGE_REVIEW_PENDING',
  CLOCKOUT_TIME_CHANGE_PENDING: 'CLOCKOUT_TIME_CHANGE_PENDING',
} as const;

export type BillingReadinessIssue = {
  code: string;
  message: string;
};

export type GeoPoint = { latitude: number; longitude: number };

type GeoLog = {
  status?: string | null;
  latitude?: unknown;
  longitude?: unknown;
  timestamp?: Date | string | null;
};

export type BillingReadinessVisit = {
  status?: string | null;
  startedAt?: Date | string | null;
  endedAt?: Date | string | null;
  notes?: string | null;
  latitude?: unknown;
  longitude?: unknown;
  mileageAmount?: number | string | null;
  mileageReviewStatus?: string | null;
  shiftLogHistory?: GeoLog[] | null;
};

export type BillingReadinessOptions = {
  /** Flag the shift when it is not in the APPROVED status (report/export). */
  requireApproved?: boolean;
  /** A clock-out time change request is still waiting for review. */
  hasPendingClockoutChange?: boolean;
};

const START_LOG = 'START';
const END_LOGS = new Set(['END', 'SUBMITTED']);

export function hasValidGeo(latitude: unknown, longitude: unknown): boolean {
  if (latitude === null || latitude === undefined || latitude === '') {
    return false;
  }
  if (longitude === null || longitude === undefined || longitude === '') {
    return false;
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 || lng === 0) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return true;
}

function toGeoPoint(latitude: unknown, longitude: unknown): GeoPoint | null {
  if (!hasValidGeo(latitude, longitude)) return null;
  return { latitude: Number(latitude), longitude: Number(longitude) };
}

/**
 * Geo in comes from the START log (falling back to the visit coordinates,
 * which are captured at clock-in). Geo out comes from the END/SUBMITTED log
 * (or the last log), with the same fallback. The Ready to Bill report shows
 * exactly these values, so the billing status always agrees with the columns.
 */
export function resolveGeoInOut(visit: BillingReadinessVisit): {
  geoIn: GeoPoint | null;
  geoOut: GeoPoint | null;
} {
  const sortedLogs = [...(visit.shiftLogHistory ?? [])].sort(
    (a, b) =>
      new Date(a.timestamp ?? 0).getTime() -
      new Date(b.timestamp ?? 0).getTime(),
  );
  const startLog = sortedLogs.find((log) => log.status === START_LOG);
  const endLog =
    sortedLogs.find((log) => END_LOGS.has(String(log.status))) ??
    sortedLogs[sortedLogs.length - 1];
  const visitGeo = toGeoPoint(visit.latitude, visit.longitude);

  return {
    geoIn: toGeoPoint(startLog?.latitude, startLog?.longitude) ?? visitGeo,
    geoOut: toGeoPoint(endLog?.latitude, endLog?.longitude) ?? visitGeo,
  };
}

export function trimmedNotesLength(notes: unknown): number {
  return typeof notes === 'string' ? notes.trim().length : 0;
}

export function hasRequiredShiftNotes(notes: unknown): boolean {
  return trimmedNotesLength(notes) >= MIN_SHIFT_NOTES_LENGTH;
}

export function shiftNotesTooShortMessage(notes: unknown): string {
  return `Shift notes must be at least ${MIN_SHIFT_NOTES_LENGTH} characters (currently ${trimmedNotesLength(notes)}).`;
}

/**
 * Single source of truth for "can this shift be billed". Used by approval,
 * the Ready to Bill report and both billing exports so they always agree.
 */
export function getBillingReadinessIssues(
  visit: BillingReadinessVisit,
  options: BillingReadinessOptions = {},
): BillingReadinessIssue[] {
  const issues: BillingReadinessIssue[] = [];

  if (options.requireApproved && visit.status !== SHIFT_STATUS.APPROVED) {
    issues.push({
      code: BILLING_READINESS_CODES.NOT_APPROVED,
      message: 'This timesheet is not approved.',
    });
  }
  if (!visit.startedAt) {
    issues.push({
      code: BILLING_READINESS_CODES.MISSING_CLOCK_IN,
      message: 'Clock in time is required.',
    });
  }
  if (!visit.endedAt) {
    issues.push({
      code: BILLING_READINESS_CODES.MISSING_CLOCK_OUT,
      message: 'Clock out time is required.',
    });
  }

  const { geoIn, geoOut } = resolveGeoInOut(visit);
  if (!geoIn) {
    issues.push({
      code: BILLING_READINESS_CODES.MISSING_GEO_IN,
      message: 'Geo in location is required.',
    });
  }
  if (!geoOut) {
    issues.push({
      code: BILLING_READINESS_CODES.MISSING_GEO_OUT,
      message: 'Geo out location is required.',
    });
  }

  if (!hasRequiredShiftNotes(visit.notes)) {
    issues.push({
      code: BILLING_READINESS_CODES.NOTES_TOO_SHORT,
      message: shiftNotesTooShortMessage(visit.notes),
    });
  }

  if (
    visit.mileageAmount != null &&
    Number(visit.mileageAmount) > 0 &&
    visit.mileageReviewStatus === MileageReviewStatus.PENDING
  ) {
    issues.push({
      code: BILLING_READINESS_CODES.MILEAGE_REVIEW_PENDING,
      message: 'Mileage claim must be reviewed before billing.',
    });
  }

  if (options.hasPendingClockoutChange) {
    issues.push({
      code: BILLING_READINESS_CODES.CLOCKOUT_TIME_CHANGE_PENDING,
      message: 'Clock-out time change request must be reviewed before billing.',
    });
  }

  return issues;
}

export function describeBillingReadinessIssues(
  issues: BillingReadinessIssue[],
): string {
  return issues.map((issue) => issue.message).join(' ');
}

/** Error code carried by the 422 export response when timesheets are flagged. */
export const BILLING_NOT_READY_CODE = 'BILLING_NOT_READY';

export type BillingStatusLabel = 'Ready to bill' | 'Not ready';

export function billingStatusLabel(
  issues: BillingReadinessIssue[],
): BillingStatusLabel {
  return issues.length === 0 ? 'Ready to bill' : 'Not ready';
}

/** One flagged timesheet in the export warning payload. */
export type FlaggedTimesheet = {
  visitId: string;
  dspName: string;
  clientName: string;
  date: Date | null;
  reasons: BillingReadinessIssue[];
};

type NamedPerson = {
  firstName?: string | null;
  lastName?: string | null;
} | null;

function personName(person: NamedPerson | undefined): string {
  return (
    `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'N/A'
  );
}

export function buildFlaggedTimesheet(
  visit: {
    id: string;
    startedAt?: Date | string | null;
    dsp?: NamedPerson;
    patient?: NamedPerson;
  },
  reasons: BillingReadinessIssue[],
): FlaggedTimesheet {
  return {
    visitId: visit.id,
    dspName: personName(visit.dsp),
    clientName: personName(visit.patient),
    date: visit.startedAt ? new Date(visit.startedAt) : null,
    reasons,
  };
}

const MAX_FLAGGED_IN_MESSAGE = 5;

/** Human-readable summary listing each flagged timesheet and its reasons. */
export function buildBillingNotReadyMessage(
  flagged: FlaggedTimesheet[],
  totalSelected: number,
): string {
  const details = flagged
    .slice(0, MAX_FLAGGED_IN_MESSAGE)
    .map((item) => {
      const date = item.date ? item.date.toISOString().slice(0, 10) : 'N/A';
      const reasons = item.reasons.map((reason) => reason.message).join(' ');
      return `${item.dspName} / ${item.clientName} (${date}): ${reasons}`;
    })
    .join(' | ');
  const more =
    flagged.length > MAX_FLAGGED_IN_MESSAGE
      ? ` | and ${flagged.length - MAX_FLAGGED_IN_MESSAGE} more.`
      : '';
  return `${flagged.length} of ${totalSelected} selected timesheet(s) are not ready to bill. ${details}${more}`;
}

