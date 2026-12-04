import { BadRequestException } from '@nestjs/common';
import type { ShiftScheduleRecurrence } from '@modules/shift-schedule/shift-schedule.types';
import {
  expandOccurrences,
  isOvernightTimeWindow,
} from '@modules/shift-schedule/utils/occurrence-expander.util';
import type { DspAvailability } from '../entities/dsp-availability.entity';
import {
  formatTimeLabel,
  getDayLabel,
  getDayOfWeekFromDateString,
  hasCustomAvailabilityDateRange,
  isDateWithinRange,
  isShiftWithinAvailability,
  normalizeTimeValue,
} from './availability-validation.util';
import { normalizeOccurrenceDate } from '@modules/shift-schedule/utils/occurrence-date.util';

/** Availability intervals are HH:mm within one day, so 23:59 is the last minute. */
const END_OF_DAY_TIME = '23:59';
const START_OF_DAY_TIME = '00:00';

export function mapAvailabilityDaysByWeekday(
  availability: DspAvailability,
): Map<
  number,
  { isActive: boolean; intervals: { startTime: string; endTime: string }[] }
> {
  const map = new Map<
    number,
    { isActive: boolean; intervals: { startTime: string; endTime: string }[] }
  >();

  for (const day of availability.days ?? []) {
    map.set(day.dayOfWeek, {
      isActive: day.isActive,
      intervals: (day.intervals ?? []).map((interval) => ({
        startTime: normalizeTimeValue(interval.startTime),
        endTime: normalizeTimeValue(interval.endTime),
      })),
    });
  }

  return map;
}

function formatIntervalRange(interval: {
  startTime: string;
  endTime: string;
}): string {
  return `${formatTimeLabel(interval.startTime)}–${formatTimeLabel(interval.endTime)}`;
}

function formatShiftTimeRange(startTime: string, endTime: string): string {
  return `${formatTimeLabel(startTime)}–${formatTimeLabel(endTime)}`;
}

function buildAvailabilityTimeHint(
  dayOfWeek: number,
  dayConfig:
    | { isActive: boolean; intervals: { startTime: string; endTime: string }[] }
    | undefined,
  dayMap: Map<
    number,
    { isActive: boolean; intervals: { startTime: string; endTime: string }[] }
  >,
): string {
  const dayLabel = getDayLabel(dayOfWeek);

  if (!dayConfig?.isActive || !dayConfig.intervals.length) {
    const activeDays = [...dayMap.entries()]
      .filter(([, config]) => config.isActive && config.intervals.length > 0)
      .sort(([a], [b]) => a - b)
      .map(([dow, config]) => {
        const ranges = config.intervals.map(formatIntervalRange).join(', ');
        return `${getDayLabel(dow)} ${ranges}`;
      });

    if (!activeDays.length) {
      return 'No weekly availability windows are configured for this DSP.';
    }

    return `${dayLabel} is not an active availability day. Available windows: ${activeDays.join('; ')}.`;
  }

  const ranges = dayConfig.intervals.map(formatIntervalRange).join(', ');
  return `Available times for ${dayLabel}: ${ranges}.`;
}

export function validateShiftOccurrenceAgainstAvailability(
  availability: DspAvailability | null | undefined,
  occurrenceDate: string,
  startTime: string,
  endTime: string,
): void {
  if (!availability || availability.status !== 'ACTIVE') {
    throw new BadRequestException(
      'DSP has no active availability configured for scheduling',
    );
  }

  if (
    hasCustomAvailabilityDateRange(availability) &&
    !isDateWithinRange(
      occurrenceDate,
      availability.startDate!,
      availability.endDate!,
    )
  ) {
    throw new BadRequestException(
      `Shift on ${occurrenceDate} is outside the DSP availability date range (${availability.startDate} to ${availability.endDate})`,
    );
  }

  const isExcluded = (availability.excludeDates ?? []).some((row) => {
    const excludeDate = normalizeOccurrenceDate(row.excludeDate);
    return excludeDate === occurrenceDate;
  });
  if (isExcluded) {
    throw new BadRequestException(
      `Shift on ${occurrenceDate} falls on an excluded availability date`,
    );
  }

  const dayOfWeek = getDayOfWeekFromDateString(occurrenceDate);
  const dayMap = mapAvailabilityDaysByWeekday(availability);
  const dayConfig = dayMap.get(dayOfWeek);

  // MED-BUG-01: an overnight shift (end before start) runs from the start
  // time to the end of the occurrence day, then from midnight to the end time
  // on the next day. Both parts must fall inside the DSP's availability.
  if (isOvernightTimeWindow(startTime, endTime)) {
    const nextDayOfWeek = (dayOfWeek + 1) % 7;
    const nextDayConfig = dayMap.get(nextDayOfWeek);
    const firstPartOk = isShiftWithinAvailability(
      dayOfWeek,
      startTime,
      END_OF_DAY_TIME,
      dayConfig,
    );
    const secondPartOk = isShiftWithinAvailability(
      nextDayOfWeek,
      START_OF_DAY_TIME,
      endTime,
      nextDayConfig,
    );
    if (!firstPartOk || !secondPartOk) {
      const hintDay = firstPartOk ? nextDayOfWeek : dayOfWeek;
      const availabilityHint = buildAvailabilityTimeHint(
        hintDay,
        dayMap.get(hintDay),
        dayMap,
      );
      throw new BadRequestException(
        `Overnight shift on ${occurrenceDate} (${formatShiftTimeRange(startTime, endTime)}, ends the next day) is outside DSP availability. ${availabilityHint}`,
      );
    }
    return;
  }

  if (!isShiftWithinAvailability(dayOfWeek, startTime, endTime, dayConfig)) {
    const availabilityHint = buildAvailabilityTimeHint(
      dayOfWeek,
      dayConfig,
      dayMap,
    );
    throw new BadRequestException(
      `Shift on ${occurrenceDate} (${formatShiftTimeRange(startTime, endTime)}) is outside DSP availability. ${availabilityHint}`,
    );
  }
}

export function buildAvailabilityExcludeDateSet(
  availability: DspAvailability | null | undefined,
): Set<string> {
  return new Set(
    (availability?.excludeDates ?? [])
      .map((row) => normalizeOccurrenceDate(row.excludeDate))
      .filter((date): date is string => Boolean(date)),
  );
}

export function validateScheduleRecurrenceAgainstAvailability(
  availability: DspAvailability | null | undefined,
  recurrence: ShiftScheduleRecurrence,
  startTime: string,
  endTime: string,
  dspLabel = 'DSP',
): void {
  const rangeStart = new Date(`${recurrence.startDate}T00:00:00`);
  const rangeEnd = new Date(`${recurrence.endDate}T23:59:59`);
  const allOccurrences = expandOccurrences(recurrence, rangeStart, rangeEnd);

  if (!allOccurrences.length) {
    throw new BadRequestException(
      'Schedule recurrence produces no occurrences',
    );
  }

  const excludeSet = buildAvailabilityExcludeDateSet(availability);
  const occurrences = allOccurrences.filter((date) => !excludeSet.has(date));

  if (!occurrences.length) {
    throw new BadRequestException(
      `${dspLabel}: All selected dates fall on excluded or unavailable dates`,
    );
  }

  for (const occurrenceDate of occurrences) {
    try {
      validateShiftOccurrenceAgainstAvailability(
        availability,
        occurrenceDate,
        startTime,
        endTime,
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw new BadRequestException(`${dspLabel}: ${error.message}`);
      }
      throw error;
    }
  }
}
