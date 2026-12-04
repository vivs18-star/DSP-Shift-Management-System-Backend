import moment from 'moment-timezone';
import { EmailAlertFrequencyConfig } from './email-alert.types';

/**
 * MED-BUG-04: the time zone alert send windows are evaluated in. There is no
 * per-organization time zone column yet (HIGH-BUG-10), so every organization
 * uses the agency's zone until it lands.
 */
export const EMAIL_ALERT_DEFAULT_TIME_ZONE = 'America/Chicago';

export type LocalClock = {
  /** Minutes since local midnight, 0..1439. */
  minuteOfDay: number;
  /** 0 = Sunday .. 6 = Saturday, matching daysOfWeek. */
  dayOfWeek: number;
  dayOfMonth: number;
  lastDayOfMonth: number;
};

export function localClock(
  now: Date,
  timeZone: string = EMAIL_ALERT_DEFAULT_TIME_ZONE,
): LocalClock {
  const zone = moment.tz.zone(timeZone) ? timeZone : EMAIL_ALERT_DEFAULT_TIME_ZONE;
  const local = moment.tz(now, zone);
  return {
    minuteOfDay: local.hours() * 60 + local.minutes(),
    dayOfWeek: local.day(),
    dayOfMonth: local.date(),
    lastDayOfMonth: local.daysInMonth(),
  };
}

export function parseTimeToMinutes(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Inclusive window check that also handles windows crossing midnight. */
export function isMinuteWithinWindow(
  minute: number,
  start: number,
  end: number,
): boolean {
  if (start <= end) return minute >= start && minute <= end;
  return minute >= start || minute <= end;
}

export function isAllowedDay(
  days: number[] | undefined,
  dayOfWeek: number,
): boolean {
  return !days?.length || days.includes(dayOfWeek);
}

export function isInQuietHours(
  config: EmailAlertFrequencyConfig,
  clock: LocalClock,
): boolean {
  if (!config.quietHours?.enabled) return false;
  const start = parseTimeToMinutes(config.quietHours.startTime);
  const end = parseTimeToMinutes(config.quietHours.endTime);
  if (start === null || end === null) return false;
  return isMinuteWithinWindow(clock.minuteOfDay, start, end);
}

/**
 * MED-BUG-04: whether a recurring alert may send now. The configured
 * startTime / endTime window, the selected days and quiet hours were saved
 * but never read, so recurring alerts fired around the clock.
 */
export function isWithinRecurringSendWindow(
  config: EmailAlertFrequencyConfig,
  clock: LocalClock,
): boolean {
  if (!isAllowedDay(config.daysOfWeek, clock.dayOfWeek)) return false;
  const start = parseTimeToMinutes(config.startTime);
  const end = parseTimeToMinutes(config.endTime);
  if (
    start !== null &&
    end !== null &&
    !isMinuteWithinWindow(clock.minuteOfDay, start, end)
  ) {
    return false;
  }
  return !isInQuietHours(config, clock);
}

/** MED-BUG-04: whether a scheduled alert is due this minute (local time). */
export function isScheduledAlertDue(
  config: EmailAlertFrequencyConfig,
  clock: LocalClock,
): boolean {
  const target = parseTimeToMinutes(config.timeOfDay);
  if (target === null || clock.minuteOfDay !== target) return false;

  const repeatType = config.repeatType || 'daily';
  if (repeatType === 'weekly' && !isAllowedDay(config.daysOfWeek, clock.dayOfWeek)) {
    return false;
  }
  if (repeatType === 'monthly') {
    const monthlyDays = Array.isArray(config.monthlyDays)
      ? config.monthlyDays
      : config.dayOfMonth
        ? [config.dayOfMonth]
        : [];
    const isSelectedDate = monthlyDays.includes(clock.dayOfMonth);
    const isLastDay =
      config.monthlyLastDay === true &&
      clock.dayOfMonth === clock.lastDayOfMonth;
    if (!isSelectedDate && !isLastDay) return false;
  }
  return !isInQuietHours(config, clock);
}
