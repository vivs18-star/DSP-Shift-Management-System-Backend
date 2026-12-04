import { QueryFailedError } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import {
  OFFLINE_CLOCK_EVENT_UNIQUE_INDEX,
  OfflineClockAction,
  OfflineClockReviewFlag,
} from './entities/offline-clock-event.entity';
import {
  computeReviewFlags,
  isOfflineClockEventConflict,
} from './offline-clock.util';

const NOW = new Date('2026-11-14T12:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('computeReviewFlags', () => {
  it('returns no flags for a clean clock-in on a scheduled shift with GPS', () => {
    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_IN,
        deviceCapturedAt: at('2026-11-14T09:00:00Z'),
        hasLocation: true,
        now: NOW,
        visit: {
          status: SHIFT_STATUS.SCHEDULED,
          startedAt: null,
          endedAt: null,
        },
        priorEvents: [],
      }),
    ).toEqual([]);
  });

  it('flags a missing location instead of rejecting', () => {
    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_IN,
        deviceCapturedAt: at('2026-11-14T09:00:00Z'),
        hasLocation: false,
        now: NOW,
        visit: {
          status: SHIFT_STATUS.SCHEDULED,
          startedAt: null,
          endedAt: null,
        },
        priorEvents: [],
      }),
    ).toEqual([OfflineClockReviewFlag.LOCATION_UNAVAILABLE]);
  });

  it('pairs a clock-out with an earlier queued offline clock-in', () => {
    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_OUT,
        deviceCapturedAt: at('2026-11-14T11:00:00Z'),
        hasLocation: true,
        now: NOW,
        visit: {
          status: SHIFT_STATUS.SCHEDULED,
          startedAt: null,
          endedAt: null,
        },
        priorEvents: [
          {
            action: OfflineClockAction.CLOCK_IN,
            deviceCapturedAt: at('2026-11-14T09:00:00Z'),
          },
        ],
      }),
    ).toEqual([]);
  });

  it('flags clock-outs with no clock-in, or before every clock-in', () => {
    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_OUT,
        deviceCapturedAt: at('2026-11-14T11:00:00Z'),
        hasLocation: true,
        now: NOW,
        visit: null,
        priorEvents: [],
      }),
    ).toEqual([
      OfflineClockReviewFlag.NO_LINKED_SHIFT,
      OfflineClockReviewFlag.CLOCK_OUT_WITHOUT_CLOCK_IN,
    ]);

    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_OUT,
        deviceCapturedAt: at('2026-11-14T08:00:00Z'),
        hasLocation: true,
        now: NOW,
        visit: {
          status: SHIFT_STATUS.RUNNING,
          startedAt: at('2026-11-14T09:00:00Z'),
          endedAt: null,
        },
        priorEvents: [],
      }),
    ).toEqual([OfflineClockReviewFlag.CLOCK_OUT_BEFORE_CLOCK_IN]);
  });

  it('flags conflicts with the shift state and future device time', () => {
    expect(
      computeReviewFlags({
        action: OfflineClockAction.CLOCK_IN,
        deviceCapturedAt: at('2026-11-14T13:00:00Z'),
        hasLocation: true,
        now: NOW,
        visit: {
          status: SHIFT_STATUS.CANCELLED,
          startedAt: at('2026-11-14T09:00:00Z'),
          endedAt: null,
        },
        priorEvents: [
          {
            action: OfflineClockAction.CLOCK_IN,
            deviceCapturedAt: at('2026-11-14T09:00:00Z'),
          },
        ],
      }),
    ).toEqual([
      OfflineClockReviewFlag.DEVICE_TIME_IN_FUTURE,
      OfflineClockReviewFlag.SHIFT_CANCELLED,
      OfflineClockReviewFlag.DUPLICATE_ACTION,
      OfflineClockReviewFlag.SHIFT_ALREADY_CLOCKED_IN,
    ]);
  });
});

describe('isOfflineClockEventConflict', () => {
  const conflict = (constraint: string) => {
    const error = new QueryFailedError('INSERT', [], new Error('dup'));
    (error as unknown as { driverError: unknown }).driverError = {
      code: '23505',
      constraint,
    };
    return error;
  };

  it('matches only the offline clock unique index', () => {
    expect(
      isOfflineClockEventConflict(conflict(OFFLINE_CLOCK_EVENT_UNIQUE_INDEX)),
    ).toBe(true);
    expect(isOfflineClockEventConflict(conflict('other_index'))).toBe(false);
    expect(isOfflineClockEventConflict(new Error('x'))).toBe(false);
  });
});
