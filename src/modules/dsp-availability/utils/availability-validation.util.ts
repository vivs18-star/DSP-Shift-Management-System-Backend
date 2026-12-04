import { BadRequestException } from '@nestjs/common';
import { isBefore, parseISO, startOfDay } from 'date-fns';
import type {
  AvailabilityDayDto,
  AvailabilityIntervalDto,
} from '../dto/dsp-availability.dto';

export type TimeInterval = { startTime: string; endTime: string };

const DAY_LABELS: Record<number, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export function getDayLabel(dayOfWeek: number): string {
  return DAY_LABELS[dayOfWeek] ?? `Day ${dayOfWeek}`;
}

export function normalizeTimeValue(time: string): string {
  if (!time?.trim()) {
    throw new BadRequestException('Time value is required');
  }

  if (time.includes('T')) {
    const date = new Date(time);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid time value: ${time}`);
    }
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) {
    throw new BadRequestException(
      `Invalid time format "${time}". Use HH:mm (e.g. 08:00).`,
    );
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    throw new BadRequestException(`Invalid time value: ${time}`);
  }

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function parseTimeToMinutes(time: string): number {
  const normalized = normalizeTimeValue(time);
  const [hours, minutes] = normalized.split(':').map(Number);
  return hours * 60 + minutes;
}

export function formatTimeLabel(time: string): string {
  const normalized = normalizeTimeValue(time);
  const [hours, minutes] = normalized.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function validateIntervalWindow(
  interval: TimeInterval,
  label = 'Interval',
): void {
  const startMins = parseTimeToMinutes(interval.startTime);
  const endMins = parseTimeToMinutes(interval.endTime);
  if (endMins <= startMins) {
    throw new BadRequestException(
      `${label}: end time (${formatTimeLabel(interval.endTime)}) must be after start time (${formatTimeLabel(interval.startTime)})`,
    );
  }
}

export function intervalsOverlap(a: TimeInterval, b: TimeInterval): boolean {
  const aStart = parseTimeToMinutes(normalizeTimeValue(a.startTime));
  const aEnd = parseTimeToMinutes(normalizeTimeValue(a.endTime));
  const bStart = parseTimeToMinutes(normalizeTimeValue(b.startTime));
  const bEnd = parseTimeToMinutes(normalizeTimeValue(b.endTime));
  return aStart < bEnd && bStart < aEnd;
}

export function isDuplicateInterval(a: TimeInterval, b: TimeInterval): boolean {
  return (
    normalizeTimeValue(a.startTime) === normalizeTimeValue(b.startTime) &&
    normalizeTimeValue(a.endTime) === normalizeTimeValue(b.endTime)
  );
}

export function validateDayIntervals(
  dayOfWeek: number,
  intervals: AvailabilityIntervalDto[],
): void {
  const dayLabel = getDayLabel(dayOfWeek);

  if (!intervals.length) {
    throw new BadRequestException(
      `${dayLabel}: at least one interval is required for active days`,
    );
  }

  const normalizedIntervals = intervals.map((interval) => ({
    startTime: normalizeTimeValue(interval.startTime),
    endTime: normalizeTimeValue(interval.endTime),
  }));

  for (let i = 0; i < normalizedIntervals.length; i += 1) {
    validateIntervalWindow(
      normalizedIntervals[i],
      `${dayLabel} interval ${i + 1}`,
    );
  }

  for (let i = 0; i < normalizedIntervals.length; i += 1) {
    for (let j = i + 1; j < normalizedIntervals.length; j += 1) {
      if (isDuplicateInterval(normalizedIntervals[i], normalizedIntervals[j])) {
        throw new BadRequestException(
          `${dayLabel}: duplicate availability intervals are not allowed`,
        );
      }
      if (intervalsOverlap(normalizedIntervals[i], normalizedIntervals[j])) {
        throw new BadRequestException(
          `${dayLabel}: overlapping availability intervals are not allowed`,
        );
      }
    }
  }
}

export function sanitizeAvailabilityDays(
  days: AvailabilityDayDto[],
): AvailabilityDayDto[] {
  return days.map((day) => ({
    ...day,
    intervals: day.isActive
      ? (day.intervals ?? []).map((interval) => ({
          startTime: normalizeTimeValue(interval.startTime),
          endTime: normalizeTimeValue(interval.endTime),
        }))
      : [],
  }));
}

export function validateWeeklyDays(days: AvailabilityDayDto[]): void {
  if (days.length !== 7) {
    throw new BadRequestException(
      'All seven days of the week must be provided',
    );
  }

  const seen = new Set<number>();
  let activeCount = 0;

  for (const day of days) {
    if (seen.has(day.dayOfWeek)) {
      throw new BadRequestException(
        'Duplicate dayOfWeek values are not allowed',
      );
    }
    seen.add(day.dayOfWeek);

    if (day.isActive) {
      activeCount += 1;
      validateDayIntervals(day.dayOfWeek, day.intervals ?? []);
    }
  }

  if (activeCount === 0) {
    throw new BadRequestException('At least one active day is required');
  }
}

export function resolveAvailabilityDateRange(input: {
  startDate?: string | null;
  endDate?: string | null;
}): { startDate: string; endDate: string } | null {
  const startDate = input.startDate?.trim() || null;
  const endDate = input.endDate?.trim() || null;

  if (!startDate && !endDate) {
    return null;
  }

  if (!startDate || !endDate) {
    throw new BadRequestException(
      'Both startDate and endDate are required when using a custom date range',
    );
  }

  if (endDate <= startDate) {
    throw new BadRequestException('endDate must be after startDate');
  }

  return { startDate, endDate };
}

export function hasCustomAvailabilityDateRange(input: {
  startDate?: string | null;
  endDate?: string | null;
}): boolean {
  return Boolean(input.startDate?.trim() && input.endDate?.trim());
}

export function isShiftWithinAvailability(
  dayOfWeek: number,
  shiftStartTime: string,
  shiftEndTime: string,
  activeDay:
    | {
        isActive: boolean;
        intervals: TimeInterval[];
      }
    | undefined,
): boolean {
  if (!activeDay?.isActive) return false;

  const shiftStart = parseTimeToMinutes(normalizeTimeValue(shiftStartTime));
  const shiftEnd = parseTimeToMinutes(normalizeTimeValue(shiftEndTime));

  return activeDay.intervals.some((interval) => {
    const intervalStart = parseTimeToMinutes(
      normalizeTimeValue(interval.startTime),
    );
    const intervalEnd = parseTimeToMinutes(
      normalizeTimeValue(interval.endTime),
    );
    return shiftStart >= intervalStart && shiftEnd <= intervalEnd;
  });
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.getDay();
}

export function isDateWithinRange(
  dateStr: string,
  startDate: string,
  endDate: string,
): boolean {
  return dateStr >= startDate && dateStr <= endDate;
}

export function sanitizeExcludeDates(dates?: string[] | null): string[] {
  if (!dates?.length) return [];

  const normalized = dates
    .map((date) => date?.trim().slice(0, 10))
    .filter((date): date is string => Boolean(date));

  return [...new Set(normalized)].sort();
}

export function isPastDateString(dateStr: string): boolean {
  const date = parseISO(dateStr);
  return isBefore(startOfDay(date), startOfDay(new Date()));
}

export function validateExcludeDates(
  excludeDates: string[],
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  activeWeekdays?: Set<number>,
): void {
  const hasRange = Boolean(startDate && endDate);

  for (const date of excludeDates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException(`Invalid exclude date: ${date}`);
    }

    if (isPastDateString(date)) {
      throw new BadRequestException(
        `Exclude date ${date} cannot be in the past`,
      );
    }

    if (hasRange && !isDateWithinRange(date, startDate!, endDate!)) {
      throw new BadRequestException(
        `Exclude date ${date} is outside availability range (${startDate} to ${endDate})`,
      );
    }

    if (
      hasRange &&
      activeWeekdays &&
      !activeWeekdays.has(getDayOfWeekFromDateString(date))
    ) {
      throw new BadRequestException(
        `Exclude date ${date} falls on ${getDayLabel(getDayOfWeekFromDateString(date))}, which is not an active availability day`,
      );
    }
  }
}
