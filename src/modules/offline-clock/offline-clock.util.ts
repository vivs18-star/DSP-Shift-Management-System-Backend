import { QueryFailedError } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import {
  OFFLINE_CLOCK_EVENT_UNIQUE_INDEX,
  OfflineClockAction,
  OfflineClockReviewFlag,
} from './entities/offline-clock-event.entity';

/** Device clocks drift; only flag captures clearly ahead of server time. */
export const DEVICE_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

/** Window used to pair shift-less offline actions with each other. */
export const SHIFTLESS_PAIRING_WINDOW_MS = 24 * 60 * 60 * 1000;

export const GENERIC_OFFLINE_CLOCK_SYNC_ERROR =
  'Server error while saving this clock action. It will be retried.';

export type OfflineClockSyncOutcome =
  | 'accepted'
  | 'duplicate'
  | 'rejected'
  | 'failed';

export type OfflineClockSyncResult = {
  clientEventId: string;
  outcome: OfflineClockSyncOutcome;
  id: string | null;
  status: string | null;
  isOfficial: boolean;
  reviewFlags: OfflineClockReviewFlag[];
  httpStatus?: number | null;
  reason?: string;
};

export type ReviewFlagVisit = {
  status: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
};

export type ReviewFlagInput = {
  action: OfflineClockAction;
  deviceCapturedAt: Date;
  hasLocation: boolean;
  now: Date;
  visit: ReviewFlagVisit | null;
  /** Earlier offline actions on the same shift (pending or validated). */
  priorEvents: { action: OfflineClockAction; deviceCapturedAt: Date }[];
};

/**
 * Compliance hints for reviewers. Flags never reject an event: the device
 * captured it and the record is kept; review decides whether it is official.
 */
export function computeReviewFlags(
  input: ReviewFlagInput,
): OfflineClockReviewFlag[] {
  const flags: OfflineClockReviewFlag[] = [];
  const { action, deviceCapturedAt, visit, priorEvents } = input;

  if (!input.hasLocation) {
    flags.push(OfflineClockReviewFlag.LOCATION_UNAVAILABLE);
  }

  if (
    deviceCapturedAt.getTime() >
    input.now.getTime() + DEVICE_CLOCK_SKEW_TOLERANCE_MS
  ) {
    flags.push(OfflineClockReviewFlag.DEVICE_TIME_IN_FUTURE);
  }

  if (!visit) {
    flags.push(OfflineClockReviewFlag.NO_LINKED_SHIFT);
  } else if (visit.status === SHIFT_STATUS.CANCELLED) {
    flags.push(OfflineClockReviewFlag.SHIFT_CANCELLED);
  }

  if (priorEvents.some((e) => e.action === action)) {
    flags.push(OfflineClockReviewFlag.DUPLICATE_ACTION);
  }

  if (action === OfflineClockAction.CLOCK_IN) {
    if (visit?.startedAt) {
      flags.push(OfflineClockReviewFlag.SHIFT_ALREADY_CLOCKED_IN);
    }
    return flags;
  }

  if (visit?.endedAt) {
    flags.push(OfflineClockReviewFlag.SHIFT_ALREADY_CLOCKED_OUT);
  }

  // Pair with any known clock-in (online or queued offline) at or before it.
  const clockOutMs = deviceCapturedAt.getTime();
  const clockInTimes = [
    ...(visit?.startedAt ? [new Date(visit.startedAt).getTime()] : []),
    ...priorEvents
      .filter((e) => e.action === OfflineClockAction.CLOCK_IN)
      .map((e) => new Date(e.deviceCapturedAt).getTime()),
  ];
  if (!clockInTimes.length) {
    flags.push(OfflineClockReviewFlag.CLOCK_OUT_WITHOUT_CLOCK_IN);
  } else if (!clockInTimes.some((t) => t <= clockOutMs)) {
    flags.push(OfflineClockReviewFlag.CLOCK_OUT_BEFORE_CLOCK_IN);
  }

  return flags;
}

/** Two concurrent uploads of the same queued action raced on the unique index. */
export function isOfflineClockEventConflict(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string; constraint?: string };
    }
  ).driverError;
  return (
    driverError?.code === '23505' &&
    driverError?.constraint === OFFLINE_CLOCK_EVENT_UNIQUE_INDEX
  );
}
