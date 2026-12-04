import { CarePlanFrequencyKind } from './entities/patient.entity';

/**
 * Structured timing model for care plan items (Goals, Tasks, Checklist).
 *
 * Timing is always stored as a `frequencyKind` plus its numeric parameters;
 * free-text timing (the legacy `frequency` string) is never executed.
 */

export const CARE_PLAN_INTERVAL_DAYS_MIN = 1;
export const CARE_PLAN_INTERVAL_DAYS_MAX = 365;
export const CARE_PLAN_DAY_OF_WEEK_MIN = 0;
export const CARE_PLAN_DAY_OF_WEEK_MAX = 6;

export type CarePlanTimingParam =
  | 'intervalHours'
  | 'timesPerDay'
  | 'intervalDays'
  | 'dayOfWeek';

export interface CarePlanTimingOption {
  kind: CarePlanFrequencyKind;
  label: string;
  /** Numeric parameter that must be provided for this kind. */
  requiredParam?: CarePlanTimingParam;
  /** Numeric parameter that may be provided for this kind. */
  optionalParam?: CarePlanTimingParam;
}

/** Supported timing options, in display order. */
export const CARE_PLAN_TIMING_OPTIONS: readonly CarePlanTimingOption[] = [
  { kind: CarePlanFrequencyKind.ONCE_PER_SHIFT, label: 'Every shift' },
  { kind: CarePlanFrequencyKind.AT_SHIFT_START, label: 'At shift start' },
  { kind: CarePlanFrequencyKind.AT_SHIFT_END, label: 'At shift end' },
  { kind: CarePlanFrequencyKind.DAILY, label: 'Daily' },
  {
    kind: CarePlanFrequencyKind.WEEKLY,
    label: 'Weekly',
    optionalParam: 'dayOfWeek',
  },
  {
    kind: CarePlanFrequencyKind.EVERY_X_DAYS,
    label: 'Every X days',
    requiredParam: 'intervalDays',
  },
  {
    kind: CarePlanFrequencyKind.EVERY_N_HOURS,
    label: 'Every N hours',
    requiredParam: 'intervalHours',
  },
  {
    kind: CarePlanFrequencyKind.N_TIMES_PER_DAY,
    label: 'N times per day',
    requiredParam: 'timesPerDay',
  },
];

export interface CarePlanTiming {
  frequencyKind: CarePlanFrequencyKind;
  intervalHours?: number | null;
  timesPerDay?: number | null;
  intervalDays?: number | null;
  dayOfWeek?: number | null;
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const KNOWN_KINDS = new Set<string>(Object.values(CarePlanFrequencyKind));

export function isCarePlanFrequencyKind(
  value: unknown,
): value is CarePlanFrequencyKind {
  return typeof value === 'string' && KNOWN_KINDS.has(value);
}

function isIntInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

/**
 * Returns a human-readable error when the structured timing is invalid,
 * otherwise null.
 */
export function validateCarePlanTiming(
  timing: Partial<CarePlanTiming>,
): string | null {
  const kind = timing.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT;
  if (!isCarePlanFrequencyKind(kind)) {
    return `frequency "${String(kind)}" is not a supported timing option.`;
  }
  switch (kind) {
    case CarePlanFrequencyKind.EVERY_N_HOURS:
      if (timing.intervalHours == null || timing.intervalHours < 1) {
        return 'requires intervalHours when frequency is EVERY_N_HOURS.';
      }
      break;
    case CarePlanFrequencyKind.N_TIMES_PER_DAY:
      if (timing.timesPerDay == null || timing.timesPerDay < 1) {
        return 'requires timesPerDay when frequency is N_TIMES_PER_DAY.';
      }
      break;
    case CarePlanFrequencyKind.EVERY_X_DAYS:
      if (
        !isIntInRange(
          timing.intervalDays,
          CARE_PLAN_INTERVAL_DAYS_MIN,
          CARE_PLAN_INTERVAL_DAYS_MAX,
        )
      ) {
        return `requires intervalDays (whole number ${CARE_PLAN_INTERVAL_DAYS_MIN}-${CARE_PLAN_INTERVAL_DAYS_MAX}) when frequency is EVERY_X_DAYS.`;
      }
      break;
    case CarePlanFrequencyKind.WEEKLY:
      if (
        timing.dayOfWeek != null &&
        !isIntInRange(
          timing.dayOfWeek,
          CARE_PLAN_DAY_OF_WEEK_MIN,
          CARE_PLAN_DAY_OF_WEEK_MAX,
        )
      ) {
        return 'dayOfWeek must be a whole number 0 (Sunday) to 6 (Saturday).';
      }
      break;
    default:
      break;
  }
  return null;
}

const LEGACY_EVERY_X_DAYS_RE = /^\s*every\s+(\d+)\s+days?\s*$/i;
const LEGACY_SHIFT_START_RE =
  /^\s*(at\s+)?(the\s+)?(start of shift|shift start)\s*$/i;
const LEGACY_SHIFT_END_RE = /^\s*(at\s+)?(the\s+)?(end of shift|shift end)\s*$/i;

interface LegacyTimingShape {
  frequencyKind?: CarePlanFrequencyKind | string | null;
  intervalDays?: number | null;
  /** Deprecated free-text timing still present on rows saved before 2.6. */
  frequency?: unknown;
}

/**
 * Derives structured timing from the deprecated free-text `frequency` key
 * when a stored item was never given a specific structured timing (its
 * `frequencyKind` is missing or the ONCE_PER_SHIFT fallback). Rows are not
 * rewritten in the database; the derived shape is written when the client's
 * checklist is next saved.
 *
 * Recognised: "every N days" → EVERY_X_DAYS (N capped at 365),
 * "at shift start" → AT_SHIFT_START, "at shift end" → AT_SHIFT_END.
 * Anything else falls back to the stored kind (or ONCE_PER_SHIFT).
 */
export function applyLegacyCarePlanTiming<T extends LegacyTimingShape>(
  item: T,
): T {
  if (!item || typeof item !== 'object') return item;
  const kind = item.frequencyKind;
  if (kind != null && kind !== CarePlanFrequencyKind.ONCE_PER_SHIFT) {
    return item;
  }
  const legacy = typeof item.frequency === 'string' ? item.frequency : '';
  if (!legacy.trim()) return item;

  const everyDays = LEGACY_EVERY_X_DAYS_RE.exec(legacy);
  if (everyDays) {
    const days = Number.parseInt(everyDays[1], 10);
    if (Number.isFinite(days) && days >= CARE_PLAN_INTERVAL_DAYS_MIN) {
      return {
        ...item,
        frequencyKind: CarePlanFrequencyKind.EVERY_X_DAYS,
        intervalDays: Math.min(days, CARE_PLAN_INTERVAL_DAYS_MAX),
      };
    }
  }
  if (LEGACY_SHIFT_START_RE.test(legacy)) {
    return { ...item, frequencyKind: CarePlanFrequencyKind.AT_SHIFT_START };
  }
  if (LEGACY_SHIFT_END_RE.test(legacy)) {
    return { ...item, frequencyKind: CarePlanFrequencyKind.AT_SHIFT_END };
  }
  return item;
}

/**
 * Keeps only the parameters that belong to the timing kind, so stored
 * settings never carry stale values from a previous kind.
 */
export function normalizeCarePlanTiming(
  timing: Partial<CarePlanTiming>,
): Required<CarePlanTiming> {
  const frequencyKind = isCarePlanFrequencyKind(timing.frequencyKind)
    ? timing.frequencyKind
    : CarePlanFrequencyKind.ONCE_PER_SHIFT;
  return {
    frequencyKind,
    intervalHours:
      frequencyKind === CarePlanFrequencyKind.EVERY_N_HOURS
        ? (timing.intervalHours ?? null)
        : null,
    timesPerDay:
      frequencyKind === CarePlanFrequencyKind.N_TIMES_PER_DAY
        ? (timing.timesPerDay ?? null)
        : null,
    intervalDays:
      frequencyKind === CarePlanFrequencyKind.EVERY_X_DAYS
        ? (timing.intervalDays ?? null)
        : null,
    dayOfWeek:
      frequencyKind === CarePlanFrequencyKind.WEEKLY
        ? (timing.dayOfWeek ?? null)
        : null,
  };
}

/** Display text for a structured timing (PDFs, summaries). */
export function describeCarePlanTiming(timing: Partial<CarePlanTiming>): string {
  const t = normalizeCarePlanTiming(timing);
  switch (t.frequencyKind) {
    case CarePlanFrequencyKind.AT_SHIFT_START:
      return 'At shift start';
    case CarePlanFrequencyKind.AT_SHIFT_END:
      return 'At shift end';
    case CarePlanFrequencyKind.DAILY:
      return 'Daily';
    case CarePlanFrequencyKind.WEEKLY:
      return t.dayOfWeek != null
        ? `Weekly (${WEEKDAY_NAMES[t.dayOfWeek] ?? 'any day'})`
        : 'Weekly';
    case CarePlanFrequencyKind.EVERY_X_DAYS:
      return `Every ${t.intervalDays ?? 1} day(s)`;
    case CarePlanFrequencyKind.EVERY_N_HOURS:
      return `Every ${t.intervalHours ?? 1} hour(s)`;
    case CarePlanFrequencyKind.N_TIMES_PER_DAY:
      return `${t.timesPerDay ?? 1} time(s) per day`;
    default:
      return 'Once per shift';
  }
}

interface CalendarDay {
  /** Days since the Unix epoch for the local calendar date. */
  dayNumber: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toCalendarDay(date: Date, timeZone?: string | null): CalendarDay {
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      }).formatToParts(date);
      const read = (type: string) =>
        Number(parts.find((p) => p.type === type)?.value);
      const y = read('year');
      const m = read('month');
      const d = read('day');
      if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
        year = y;
        month = m;
        day = d;
      }
    } catch {
      // Unknown time zone: fall back to UTC calendar dates.
    }
  }
  const utc = Date.UTC(year, month - 1, day);
  return {
    dayNumber: Math.round(utc / DAY_MS),
    weekday: new Date(utc).getUTCDay(),
  };
}

export interface CarePlanDueContext {
  /** Start (or scheduled start) of the shift being snapshotted. */
  shiftStart: Date;
  /** Most recent completion of this item for the client, if any. */
  lastCompletedAt?: Date | null;
  /**
   * Cadence anchor used when the item has never been completed (e.g. the
   * care plan assignment start date). Items are not due before it.
   */
  anchorDate?: Date | null;
  /** IANA time zone for calendar-day math; UTC when absent. */
  timeZone?: string | null;
}

/**
 * Whether a care plan item is due on a shift, from its structured timing.
 *
 * - Every shift / at shift start / at shift end / every N hours / N times per
 *   day: due on every shift.
 * - Daily: due unless already completed on the shift's calendar day.
 * - Weekly with dayOfWeek: due only on that weekday, unless completed that day.
 * - Weekly without dayOfWeek: due unless completed in the last 7 days.
 * - Every X days: due once intervalDays have passed since the last
 *   completion; when never completed, due from the anchor date onwards.
 */
export function isCarePlanItemDueForShift(
  timing: Partial<CarePlanTiming>,
  context: CarePlanDueContext,
): boolean {
  const t = normalizeCarePlanTiming(timing);
  const shiftDay = toCalendarDay(context.shiftStart, context.timeZone);
  const lastDay = context.lastCompletedAt
    ? toCalendarDay(context.lastCompletedAt, context.timeZone)
    : null;

  switch (t.frequencyKind) {
    case CarePlanFrequencyKind.DAILY:
      return !lastDay || lastDay.dayNumber < shiftDay.dayNumber;
    case CarePlanFrequencyKind.WEEKLY:
      if (t.dayOfWeek != null) {
        if (shiftDay.weekday !== t.dayOfWeek) return false;
        return !lastDay || lastDay.dayNumber < shiftDay.dayNumber;
      }
      return !lastDay || shiftDay.dayNumber - lastDay.dayNumber >= 7;
    case CarePlanFrequencyKind.EVERY_X_DAYS: {
      const interval = Math.max(CARE_PLAN_INTERVAL_DAYS_MIN, t.intervalDays ?? 1);
      if (lastDay) {
        return shiftDay.dayNumber - lastDay.dayNumber >= interval;
      }
      if (context.anchorDate) {
        const anchorDay = toCalendarDay(context.anchorDate, context.timeZone);
        return shiftDay.dayNumber >= anchorDay.dayNumber;
      }
      return true;
    }
    default:
      return true;
  }
}
