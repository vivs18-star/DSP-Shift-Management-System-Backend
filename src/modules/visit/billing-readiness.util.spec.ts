import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import {
  MIN_SHIFT_NOTES_LENGTH,
  getBillingReadinessIssues,
  hasRequiredShiftNotes,
  hasValidGeo,
} from './billing-readiness.util';
import { VisitService } from './visit.service';

const LONG_NOTES = 'x'.repeat(MIN_SHIFT_NOTES_LENGTH);

const geoLogs = [
  {
    status: 'START',
    latitude: '25.495017',
    longitude: '80.373624',
    timestamp: new Date('2026-10-21T16:00:00.000Z'),
  },
  {
    status: 'END',
    latitude: '25.494946',
    longitude: '80.373605',
    timestamp: new Date('2026-10-21T18:00:00.000Z'),
  },
];

describe('billing readiness helper', () => {
  it('accepts a complete approved shift', () => {
    expect(
      getBillingReadinessIssues(
        {
          status: SHIFT_STATUS.APPROVED,
          startedAt: new Date(),
          endedAt: new Date(),
          notes: LONG_NOTES,
          shiftLogHistory: geoLogs,
        },
        { requireApproved: true },
      ),
    ).toEqual([]);
  });

  it('flags missing geo in/out and notes under 60 trimmed characters', () => {
    const issues = getBillingReadinessIssues({
      status: SHIFT_STATUS.APPROVED,
      startedAt: new Date(),
      endedAt: new Date(),
      notes: `   ${'x'.repeat(MIN_SHIFT_NOTES_LENGTH - 1)}   `,
      latitude: null,
      longitude: null,
      shiftLogHistory: [],
    });
    expect(issues.map((issue) => issue.code)).toEqual([
      'MISSING_GEO_IN',
      'MISSING_GEO_OUT',
      'NOTES_TOO_SHORT',
    ]);
  });

  it('flags missing clock times, non-approved status and pending reviews', () => {
    const issues = getBillingReadinessIssues(
      {
        status: SHIFT_STATUS.COMPLETED,
        notes: LONG_NOTES,
        shiftLogHistory: geoLogs,
        mileageAmount: 4,
        mileageReviewStatus: 'PENDING',
      },
      { requireApproved: true, hasPendingClockoutChange: true },
    );
    expect(issues.map((issue) => issue.code)).toEqual([
      'NOT_APPROVED',
      'MISSING_CLOCK_IN',
      'MISSING_CLOCK_OUT',
      'MILEAGE_REVIEW_PENDING',
      'CLOCKOUT_TIME_CHANGE_PENDING',
    ]);
  });

  it('validates coordinates and note length', () => {
    expect(hasValidGeo(25.4, 80.3)).toBe(true);
    expect(hasValidGeo(null, null)).toBe(false);
    expect(hasValidGeo(0, 0)).toBe(false);
    expect(hasValidGeo(120, 80)).toBe(false);
    expect(hasRequiredShiftNotes(LONG_NOTES)).toBe(true);
    expect(hasRequiredShiftNotes(` ${'x'.repeat(59)} `)).toBe(false);
  });
});

type CaptureParams = {
  phase: 'clockIn' | 'clockOut';
  latitude?: unknown;
  longitude?: unknown;
  existingLatitude?: unknown;
  existingLongitude?: unknown;
  shiftLogs?: unknown[];
  notes?: unknown;
  exempt?: boolean;
};

const assertCapture = (params: CaptureParams) =>
  (
    VisitService.prototype as unknown as {
      assertShiftCaptureRequirements: (p: CaptureParams) => void;
    }
  ).assertShiftCaptureRequirements.call(
    Object.create(VisitService.prototype),
    params,
  );

describe('VisitService shift capture requirements', () => {
  it('rejects clock-in without geo in', () => {
    expect(() => assertCapture({ phase: 'clockIn' })).toThrow(
      BadRequestException,
    );
    expect(() => assertCapture({ phase: 'clockIn' })).toThrow(/Geo in/);
  });

  it('accepts clock-in with coordinates', () => {
    expect(() =>
      assertCapture({ phase: 'clockIn', latitude: 25.4, longitude: 80.3 }),
    ).not.toThrow();
  });

  it('rejects clock-out without geo out', () => {
    expect(() =>
      assertCapture({ phase: 'clockOut', notes: LONG_NOTES }),
    ).toThrow(/Geo out/);
  });

  it('rejects clock-out with notes under 60 characters', () => {
    expect(() =>
      assertCapture({
        phase: 'clockOut',
        shiftLogs: geoLogs,
        notes: 'Short note.',
      }),
    ).toThrow(/at least 60 characters/);
  });

  it('accepts clock-out with geo out and long notes', () => {
    expect(() =>
      assertCapture({
        phase: 'clockOut',
        existingLatitude: 25.4,
        existingLongitude: 80.3,
        shiftLogs: geoLogs,
        notes: LONG_NOTES,
      }),
    ).not.toThrow();
  });

  it('does not force admin manual entries', () => {
    expect(() =>
      assertCapture({ phase: 'clockOut', exempt: true }),
    ).not.toThrow();
  });
});
