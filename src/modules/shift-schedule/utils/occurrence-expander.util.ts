import type { ShiftScheduleRecurrence } from '../shift-schedule.types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDate(value: string): Date {
  if (!ISO_DATE.test(value)) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function daysBetween(a: Date, b: Date): number {
  const ms = startOfDay(b).getTime() - startOfDay(a).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

function weekIndexFromAnchor(
  date: Date,
  anchor: Date,
  intervalWeeks: number,
): boolean {
  const diffDays = daysBetween(anchor, date);
  if (diffDays < 0) return false;
  const weekNumber = Math.floor(diffDays / 7);
  return weekNumber % intervalWeeks === 0;
}

function matchesRecurrence(
  date: Date,
  recurrence: ShiftScheduleRecurrence,
): boolean {
  const anchor = parseIsoDate(recurrence.startDate);
  const dayOfWeek = date.getDay();

  switch (recurrence.frequency) {
    case 'DAILY': {
      const interval = Math.max(1, recurrence.interval || 1);
      const diff = daysBetween(anchor, date);
      return diff >= 0 && diff % interval === 0;
    }
    case 'EVERY_N_DAYS': {
      const interval = Math.max(1, recurrence.interval || 1);
      const diff = daysBetween(anchor, date);
      return diff >= 0 && diff % interval === 0;
    }
    case 'WEEKLY': {
      const days = recurrence.daysOfWeek ?? [];
      if (!days.includes(dayOfWeek)) return false;
      const interval = Math.max(1, recurrence.interval || 1);
      return weekIndexFromAnchor(date, anchor, interval);
    }
    case 'BIWEEKLY': {
      const days = recurrence.daysOfWeek ?? [];
      if (!days.includes(dayOfWeek)) return false;
      return weekIndexFromAnchor(date, anchor, 2);
    }
    default:
      return false;
  }
}

/**
 * Expand recurrence into ISO date strings within [fromDate, toDate],
 * intersected with recurrence.startDate..endDate. Skips dates in skipSet.
 */
export function expandOccurrences(
  recurrence: ShiftScheduleRecurrence,
  fromDate: Date,
  toDate: Date,
  skipSet: Set<string> = new Set(),
): string[] {
  const rangeStart = startOfDay(fromDate);
  const rangeEnd = startOfDay(toDate);
  const seriesStart = startOfDay(parseIsoDate(recurrence.startDate));
  const seriesEnd = startOfDay(parseIsoDate(recurrence.endDate));

  const cursorStart = rangeStart > seriesStart ? rangeStart : seriesStart;
  const cursorEnd = rangeEnd < seriesEnd ? rangeEnd : seriesEnd;

  if (cursorStart > cursorEnd) {
    return [];
  }

  const results: string[] = [];
  let cursor = new Date(cursorStart);

  while (cursor <= cursorEnd) {
    const iso = formatIsoDate(cursor);
    if (!skipSet.has(iso) && matchesRecurrence(cursor, recurrence)) {
      results.push(iso);
    }
    cursor = addDays(cursor, 1);
  }

  return results;
}

export function combineDateAndTime(
  occurrenceDate: string,
  timeHHmm: string,
): Date {
  const [year, month, day] = occurrenceDate.split('-').map(Number);
  const [hours, minutes] = timeHHmm.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
}

function timeToMinutes(timeHHmm: string): number {
  const [hours, minutes] = timeHHmm.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * MED-BUG-01: a schedule whose end time is earlier than its start time
 * (e.g. 22:00–06:00) is an overnight shift that ends on the next day.
 */
export function isOvernightTimeWindow(
  startTimeHHmm: string,
  endTimeHHmm: string,
): boolean {
  return timeToMinutes(endTimeHHmm) < timeToMinutes(startTimeHHmm);
}

/**
 * Start and end instants of one occurrence. For an overnight window the end
 * falls on the day after `occurrenceDate`, so the visit never has a zero or
 * negative duration.
 */
export function resolveOccurrenceWindow(
  occurrenceDate: string,
  startTimeHHmm: string,
  endTimeHHmm: string,
): { startAt: Date; endAt: Date } {
  const startAt = combineDateAndTime(occurrenceDate, startTimeHHmm);
  const endAt = combineDateAndTime(occurrenceDate, endTimeHHmm);
  if (endAt.getTime() <= startAt.getTime()) {
    endAt.setDate(endAt.getDate() + 1);
  }
  return { startAt, endAt };
}
