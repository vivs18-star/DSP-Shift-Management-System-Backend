import { BadRequestException } from '@nestjs/common';
import type { DspAvailability } from '../entities/dsp-availability.entity';
import {
  validateScheduleRecurrenceAgainstAvailability,
  validateShiftOccurrenceAgainstAvailability,
} from './availability-check.util';

describe('availability-check.util', () => {
  const baseAvailability: DspAvailability = {
    id: 'availability-1',
    orgId: 'org-1',
    dspId: 'dsp-1',
    startDate: '2026-07-01',
    endDate: '2026-08-31',
    status: 'ACTIVE',
    createdBy: null,
    days: [
      {
        id: 'day-1',
        availabilityId: 'availability-1',
        dayOfWeek: 1,
        isActive: true,
        intervals: [
          { id: 'int-1', dayId: 'day-1', startTime: '08:00', endTime: '17:00' },
        ],
      },
    ],
    excludeDates: [
      {
        id: 'ex-1',
        availabilityId: 'availability-1',
        excludeDate: '2026-07-15',
      },
    ],
  } as DspAvailability;

  it('rejects shifts on excluded dates', () => {
    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        baseAvailability,
        '2026-07-15',
        '09:00',
        '12:00',
      ),
    ).toThrow(BadRequestException);
  });

  it('allows shifts on non-excluded dates within availability', () => {
    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        baseAvailability,
        '2026-07-13',
        '09:00',
        '12:00',
      ),
    ).not.toThrow();
  });

  it('allows shifts on weekly schedule when no custom date range is set', () => {
    const indefiniteAvailability = {
      ...baseAvailability,
      startDate: null,
      endDate: null,
    } as DspAvailability;

    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        indefiniteAvailability,
        '2027-01-04',
        '09:00',
        '12:00',
      ),
    ).not.toThrow();
  });

  it('still rejects excluded dates when no custom date range is set', () => {
    const indefiniteAvailability = {
      ...baseAvailability,
      startDate: null,
      endDate: null,
    } as DspAvailability;

    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        indefiniteAvailability,
        '2026-07-15',
        '09:00',
        '12:00',
      ),
    ).toThrow(/excluded availability date/);
  });

  it('includes availability windows when shift time is outside availability', () => {
    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        baseAvailability,
        '2026-07-13',
        '08:00',
        '18:30',
      ),
    ).toThrow(/Available times for Monday:/);
  });

  it('includes active day windows when shift falls on inactive weekday', () => {
    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        baseAvailability,
        '2026-07-15',
        '09:00',
        '12:00',
      ),
    ).toThrow(/excluded availability date/);

    expect(() =>
      validateShiftOccurrenceAgainstAvailability(
        baseAvailability,
        '2026-07-14',
        '09:00',
        '12:00',
      ),
    ).toThrow(/Available windows:/);
  });

  describe('overnight shifts (MED-BUG-01)', () => {
    const overnightAvailability = {
      ...baseAvailability,
      days: [
        {
          id: 'day-1',
          availabilityId: 'availability-1',
          dayOfWeek: 1,
          isActive: true,
          intervals: [
            {
              id: 'int-1',
              dayId: 'day-1',
              startTime: '20:00',
              endTime: '23:59',
            },
          ],
        },
        {
          id: 'day-2',
          availabilityId: 'availability-1',
          dayOfWeek: 2,
          isActive: true,
          intervals: [
            {
              id: 'int-2',
              dayId: 'day-2',
              startTime: '00:00',
              endTime: '08:00',
            },
          ],
        },
      ],
    } as DspAvailability;

    it('MED-BUG-01: accepts a 22:00–06:00 shift covered by evening and next-morning availability', () => {
      expect(() =>
        validateShiftOccurrenceAgainstAvailability(
          overnightAvailability,
          '2026-07-13',
          '22:00',
          '06:00',
        ),
      ).not.toThrow();
    });

    it('rejects an overnight shift when the next morning is not available', () => {
      expect(() =>
        validateShiftOccurrenceAgainstAvailability(
          baseAvailability,
          '2026-07-13',
          '22:00',
          '06:00',
        ),
      ).toThrow(/Overnight shift/);
    });
  });

  describe('validateScheduleRecurrenceAgainstAvailability', () => {
    const weeklyRecurrence = {
      frequency: 'WEEKLY' as const,
      interval: 1,
      daysOfWeek: [1],
      startDate: '2026-07-06',
      endDate: '2026-07-27',
    };

    it('skips excluded dates in range and validates remaining occurrences', () => {
      expect(() =>
        validateScheduleRecurrenceAgainstAvailability(
          baseAvailability,
          weeklyRecurrence,
          '09:00',
          '12:00',
        ),
      ).not.toThrow();
    });

    it('throws when all expanded occurrences fall on excluded dates', () => {
      const allMondaysExcluded: DspAvailability = {
        ...baseAvailability,
        excludeDates: [
          {
            id: 'ex-1',
            availabilityId: 'availability-1',
            excludeDate: '2026-07-06',
          },
          {
            id: 'ex-2',
            availabilityId: 'availability-1',
            excludeDate: '2026-07-13',
          },
          {
            id: 'ex-3',
            availabilityId: 'availability-1',
            excludeDate: '2026-07-20',
          },
          {
            id: 'ex-4',
            availabilityId: 'availability-1',
            excludeDate: '2026-07-27',
          },
        ],
      } as DspAvailability;

      expect(() =>
        validateScheduleRecurrenceAgainstAvailability(
          allMondaysExcluded,
          weeklyRecurrence,
          '09:00',
          '12:00',
          'Meet DSP',
        ),
      ).toThrow(
        /Meet DSP: All selected dates fall on excluded or unavailable dates/,
      );
    });

    it('still rejects non-excluded dates outside availability time windows', () => {
      expect(() =>
        validateScheduleRecurrenceAgainstAvailability(
          baseAvailability,
          weeklyRecurrence,
          '08:00',
          '18:30',
        ),
      ).toThrow(/outside DSP availability/);
    });
  });
});
