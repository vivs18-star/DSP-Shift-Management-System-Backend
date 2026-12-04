import { CarePlanFrequencyKind } from './entities/patient.entity';
import {
  applyLegacyCarePlanTiming,
  CARE_PLAN_TIMING_OPTIONS,
  describeCarePlanTiming,
  isCarePlanItemDueForShift,
  normalizeCarePlanTiming,
  validateCarePlanTiming,
} from './care-plan-timing.util';

describe('care-plan-timing.util', () => {
  describe('CARE_PLAN_TIMING_OPTIONS', () => {
    it('exposes every supported timing kind in structured form', () => {
      const kinds = CARE_PLAN_TIMING_OPTIONS.map((o) => o.kind);
      expect(kinds).toEqual(
        expect.arrayContaining([
          CarePlanFrequencyKind.ONCE_PER_SHIFT,
          CarePlanFrequencyKind.AT_SHIFT_START,
          CarePlanFrequencyKind.AT_SHIFT_END,
          CarePlanFrequencyKind.WEEKLY,
          CarePlanFrequencyKind.EVERY_X_DAYS,
        ]),
      );
      expect(new Set(kinds).size).toBe(
        Object.values(CarePlanFrequencyKind).length,
      );
      expect(
        CARE_PLAN_TIMING_OPTIONS.find(
          (o) => o.kind === CarePlanFrequencyKind.EVERY_X_DAYS,
        )?.requiredParam,
      ).toBe('intervalDays');
    });
  });

  describe('validateCarePlanTiming', () => {
    it('requires a whole-number intervalDays for EVERY_X_DAYS', () => {
      const kind = CarePlanFrequencyKind.EVERY_X_DAYS;
      expect(validateCarePlanTiming({ frequencyKind: kind })).toMatch(
        /intervalDays/,
      );
      expect(
        validateCarePlanTiming({ frequencyKind: kind, intervalDays: 0 }),
      ).toMatch(/intervalDays/);
      expect(
        validateCarePlanTiming({ frequencyKind: kind, intervalDays: 2.5 }),
      ).toMatch(/intervalDays/);
      expect(
        validateCarePlanTiming({ frequencyKind: kind, intervalDays: 3 }),
      ).toBeNull();
    });

    it('validates the optional WEEKLY dayOfWeek range', () => {
      const kind = CarePlanFrequencyKind.WEEKLY;
      expect(validateCarePlanTiming({ frequencyKind: kind })).toBeNull();
      expect(
        validateCarePlanTiming({ frequencyKind: kind, dayOfWeek: 6 }),
      ).toBeNull();
      expect(
        validateCarePlanTiming({ frequencyKind: kind, dayOfWeek: 7 }),
      ).toMatch(/dayOfWeek/);
    });

    it('accepts shift start / end without parameters', () => {
      expect(
        validateCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.AT_SHIFT_START,
        }),
      ).toBeNull();
      expect(
        validateCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.AT_SHIFT_END,
        }),
      ).toBeNull();
    });

    it('rejects free-text timing values', () => {
      expect(
        validateCarePlanTiming({
          frequencyKind: 'every other tuesday' as CarePlanFrequencyKind,
        }),
      ).toMatch(/not a supported timing option/);
    });

    it('keeps the existing EVERY_N_HOURS / N_TIMES_PER_DAY rules', () => {
      expect(
        validateCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.EVERY_N_HOURS,
        }),
      ).toMatch(/intervalHours/);
      expect(
        validateCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.N_TIMES_PER_DAY,
        }),
      ).toMatch(/timesPerDay/);
    });
  });

  describe('applyLegacyCarePlanTiming', () => {
    type Legacy = {
      frequencyKind?: CarePlanFrequencyKind;
      intervalDays?: number | null;
      frequency?: string;
    };
    const derive = (item: Legacy): Legacy => applyLegacyCarePlanTiming(item);

    it('derives EVERY_X_DAYS from "every N days" (capped at 365)', () => {
      expect(
        derive({
          frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
          frequency: 'Every 3 days',
        }),
      ).toMatchObject({
        frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
        intervalDays: 3,
      });
      expect(derive({ frequency: 'every 900 days' })).toMatchObject({
        frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
        intervalDays: 365,
      });
      expect(derive({ frequency: 'every 0 days' }).frequencyKind).toBeUndefined();
    });

    it('derives shift start / end from free text', () => {
      expect(derive({ frequency: 'At shift start' }).frequencyKind).toBe(
        CarePlanFrequencyKind.AT_SHIFT_START,
      );
      expect(derive({ frequency: 'at the end of shift' }).frequencyKind).toBe(
        CarePlanFrequencyKind.AT_SHIFT_END,
      );
    });

    it('keeps explicit structured timing and unknown text as-is', () => {
      const weekly: Legacy = {
        frequencyKind: CarePlanFrequencyKind.WEEKLY,
        frequency: 'every 3 days',
      };
      expect(derive(weekly)).toBe(weekly);
      const unknown: Legacy = {
        frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
        frequency: 'every other tuesday',
      };
      expect(derive(unknown)).toBe(unknown);
    });
  });

  describe('normalizeCarePlanTiming', () => {
    it('drops parameters that do not belong to the kind', () => {
      expect(
        normalizeCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.AT_SHIFT_END,
          intervalDays: 4,
          dayOfWeek: 2,
          intervalHours: 3,
        }),
      ).toEqual({
        frequencyKind: CarePlanFrequencyKind.AT_SHIFT_END,
        intervalHours: null,
        timesPerDay: null,
        intervalDays: null,
        dayOfWeek: null,
      });
      expect(
        normalizeCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
          intervalDays: 4,
          dayOfWeek: 2,
        }),
      ).toMatchObject({ intervalDays: 4, dayOfWeek: null });
    });
  });

  describe('describeCarePlanTiming', () => {
    it('renders structured timing as text', () => {
      expect(
        describeCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
          intervalDays: 3,
        }),
      ).toBe('Every 3 day(s)');
      expect(
        describeCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.WEEKLY,
          dayOfWeek: 1,
        }),
      ).toBe('Weekly (Monday)');
      expect(
        describeCarePlanTiming({
          frequencyKind: CarePlanFrequencyKind.AT_SHIFT_START,
        }),
      ).toBe('At shift start');
    });
  });

  describe('isCarePlanItemDueForShift', () => {
    // 2026-06-01 is a Monday.
    const monday = new Date('2026-06-01T15:00:00Z');
    const tuesday = new Date('2026-06-02T15:00:00Z');

    it('treats every-shift, shift start and shift end as always due', () => {
      for (const frequencyKind of [
        CarePlanFrequencyKind.ONCE_PER_SHIFT,
        CarePlanFrequencyKind.AT_SHIFT_START,
        CarePlanFrequencyKind.AT_SHIFT_END,
      ]) {
        expect(
          isCarePlanItemDueForShift(
            { frequencyKind },
            { shiftStart: monday, lastCompletedAt: monday },
          ),
        ).toBe(true);
      }
    });

    it('applies WEEKLY with dayOfWeek only on the matching day', () => {
      const timing = {
        frequencyKind: CarePlanFrequencyKind.WEEKLY,
        dayOfWeek: 1,
      };
      expect(isCarePlanItemDueForShift(timing, { shiftStart: monday })).toBe(
        true,
      );
      expect(isCarePlanItemDueForShift(timing, { shiftStart: tuesday })).toBe(
        false,
      );
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-01T20:00:00Z'),
          lastCompletedAt: monday,
        }),
      ).toBe(false);
    });

    it('applies WEEKLY without dayOfWeek once per 7 days', () => {
      const timing = { frequencyKind: CarePlanFrequencyKind.WEEKLY };
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: tuesday,
          lastCompletedAt: monday,
        }),
      ).toBe(false);
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-08T09:00:00Z'),
          lastCompletedAt: monday,
        }),
      ).toBe(true);
    });

    it('applies EVERY_X_DAYS from the last completion', () => {
      const timing = {
        frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
        intervalDays: 3,
      };
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-03T09:00:00Z'),
          lastCompletedAt: monday,
        }),
      ).toBe(false);
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-04T09:00:00Z'),
          lastCompletedAt: monday,
        }),
      ).toBe(true);
    });

    it('uses the anchor date for EVERY_X_DAYS when never completed', () => {
      const timing = {
        frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
        intervalDays: 2,
      };
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: monday,
          anchorDate: tuesday,
        }),
      ).toBe(false);
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: tuesday,
          anchorDate: tuesday,
        }),
      ).toBe(true);
      expect(isCarePlanItemDueForShift(timing, { shiftStart: monday })).toBe(
        true,
      );
    });

    it('applies DAILY once per calendar day in the given time zone', () => {
      const timing = { frequencyKind: CarePlanFrequencyKind.DAILY };
      // 2026-06-02T02:00Z is still June 1 in New York.
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-02T02:00:00Z'),
          lastCompletedAt: monday,
          timeZone: 'America/New_York',
        }),
      ).toBe(false);
      expect(
        isCarePlanItemDueForShift(timing, {
          shiftStart: new Date('2026-06-02T02:00:00Z'),
          lastCompletedAt: monday,
        }),
      ).toBe(true);
    });
  });
});
