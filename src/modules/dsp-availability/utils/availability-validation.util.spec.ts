import { BadRequestException } from '@nestjs/common';
import {
  intervalsOverlap,
  isDuplicateInterval,
  normalizeTimeValue,
  resolveAvailabilityDateRange,
  sanitizeAvailabilityDays,
  sanitizeExcludeDates,
  validateExcludeDates,
  validateIntervalWindow,
  validateWeeklyDays,
} from './availability-validation.util';

describe('availability-validation.util', () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it('rejects overlapping intervals on the same day', () => {
    expect(() =>
      validateWeeklyDays([
        { dayOfWeek: 0, isActive: false, intervals: [] },
        {
          dayOfWeek: 1,
          isActive: true,
          intervals: [{ startTime: '08:00', endTime: '12:00' }],
        },
        {
          dayOfWeek: 2,
          isActive: true,
          intervals: [
            { startTime: '08:00', endTime: '12:00' },
            { startTime: '11:00', endTime: '15:00' },
          ],
        },
        { dayOfWeek: 3, isActive: false, intervals: [] },
        { dayOfWeek: 4, isActive: false, intervals: [] },
        { dayOfWeek: 5, isActive: false, intervals: [] },
        { dayOfWeek: 6, isActive: false, intervals: [] },
      ]),
    ).toThrow(BadRequestException);
  });

  it('rejects duplicate intervals', () => {
    expect(
      isDuplicateInterval(
        { startTime: '08:00', endTime: '12:00' },
        { startTime: '08:00', endTime: '12:00' },
      ),
    ).toBe(true);
  });

  it('detects overlap', () => {
    expect(
      intervalsOverlap(
        { startTime: '08:00', endTime: '12:00' },
        { startTime: '11:00', endTime: '15:00' },
      ),
    ).toBe(true);
  });

  it('normalizes ISO datetime strings to HH:mm', () => {
    const normalized = normalizeTimeValue('2026-06-24T18:30:00.000Z');
    expect(normalized).toMatch(/^\d{2}:\d{2}$/);
  });

  it('rejects invalid interval where end is before start', () => {
    expect(() =>
      validateIntervalWindow(
        { startTime: '02:00', endTime: '00:00' },
        'Monday interval 1',
      ),
    ).toThrow(BadRequestException);
  });

  it('sanitizes inactive days by removing intervals', () => {
    const sanitized = sanitizeAvailabilityDays([
      {
        dayOfWeek: 0,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 1,
        isActive: true,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 2,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 3,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 4,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 5,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
      {
        dayOfWeek: 6,
        isActive: false,
        intervals: [{ startTime: '08:00', endTime: '17:00' }],
      },
    ]);

    expect(() => validateWeeklyDays(sanitized)).not.toThrow();
    expect(sanitized.find((day) => day.dayOfWeek === 6)?.intervals).toEqual([]);
  });

  it('returns null when custom date range is not configured', () => {
    expect(resolveAvailabilityDateRange({})).toBeNull();
    expect(
      resolveAvailabilityDateRange({ startDate: null, endDate: null }),
    ).toBeNull();
  });

  it('requires both dates when partially configured', () => {
    expect(() =>
      resolveAvailabilityDateRange({ startDate: '2026-07-01' }),
    ).toThrow(BadRequestException);
  });

  it('resolves custom date range from start and end dates', () => {
    const result = resolveAvailabilityDateRange({
      startDate: '2026-07-01',
      endDate: '2026-08-31',
    });
    expect(result).toEqual({
      startDate: '2026-07-01',
      endDate: '2026-08-31',
    });
  });

  it('requires endDate after startDate for custom date range', () => {
    expect(() =>
      resolveAvailabilityDateRange({
        startDate: '2026-06-30',
        endDate: '2026-06-01',
      }),
    ).toThrow(BadRequestException);
  });

  it('deduplicates and sorts exclude dates', () => {
    expect(
      sanitizeExcludeDates(['2026-07-01', '2026-07-01', '2026-07-03']),
    ).toEqual(['2026-07-01', '2026-07-03']);
  });

  it('rejects exclude dates outside availability range', () => {
    expect(() =>
      validateExcludeDates(['2026-07-01'], '2026-07-10', '2026-08-10'),
    ).toThrow(BadRequestException);
  });

  it('accepts exclude dates inside availability range', () => {
    expect(() =>
      validateExcludeDates(['2026-07-15'], '2026-07-10', '2026-08-10'),
    ).not.toThrow();
  });

  it('accepts exclude dates on inactive weekdays without custom range', () => {
    expect(() =>
      validateExcludeDates(['2026-07-12'], null, null, new Set([1])),
    ).not.toThrow();
  });

  it('rejects past exclude dates without custom range', () => {
    expect(() => validateExcludeDates(['2000-01-01'], null, null)).toThrow(
      BadRequestException,
    );
  });

  it('rejects exclude dates on inactive weekdays when custom range is set', () => {
    expect(() =>
      validateExcludeDates(
        ['2026-07-12'],
        '2026-07-01',
        '2026-08-31',
        new Set([1]),
      ),
    ).toThrow(BadRequestException);
  });
});
