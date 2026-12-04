import { AiAuditPeriodType } from './ai-audit.constants';

export interface AiAuditPeriod {
  periodType: AiAuditPeriodType;
  /** Inclusive start (server-local midnight). */
  start: Date;
  /** Exclusive end (server-local midnight). */
  end: Date;
}

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Most recent Monday at 00:00 on or before `date`. */
const startOfIsoWeek = (date: Date) => {
  const day = startOfDay(date);
  const offset = (day.getDay() + 6) % 7; // Mon=0 … Sun=6
  day.setDate(day.getDate() - offset);
  return day;
};

/**
 * The last *completed* period before `reference`:
 * weekly = the previous Monday–Sunday, monthly = the previous calendar month.
 */
export function previousCompletedPeriod(
  periodType: AiAuditPeriodType,
  reference: Date = new Date(),
): AiAuditPeriod {
  if (periodType === AiAuditPeriodType.WEEKLY) {
    const end = startOfIsoWeek(reference);
    const start = new Date(end);
    start.setDate(start.getDate() - 7);
    return { periodType, start, end };
  }

  const end = new Date(reference.getFullYear(), reference.getMonth(), 1);
  const start = new Date(end.getFullYear(), end.getMonth() - 1, 1);
  return { periodType, start, end };
}

/** The period of the same type that ends where `period` starts. */
export function precedingPeriod(period: AiAuditPeriod): AiAuditPeriod {
  return previousCompletedPeriod(period.periodType, period.start);
}

/** The period of `periodType` that contains `date`. */
export function periodContaining(
  periodType: AiAuditPeriodType,
  date: Date,
): AiAuditPeriod {
  if (periodType === AiAuditPeriodType.WEEKLY) {
    const start = startOfIsoWeek(date);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return { periodType, start, end };
  }
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  return { periodType, start, end };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD`, server-local — used for the date columns and email text. */
export function formatAuditDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parses `YYYY-MM-DD` as a server-local date (not UTC midnight). */
export function parseAuditDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}
