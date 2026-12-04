/** Remaining-hours alerts are in-app only. */
export const REMAINING_HOURS_IN_APP_CHANNEL = 'IN_APP' as const;

export enum RemainingHoursAlertFrequencyKind {
  ONCE_PER_SHIFT = 'ONCE_PER_SHIFT',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  EVERY_N_HOURS = 'EVERY_N_HOURS',
  N_TIMES_PER_DAY = 'N_TIMES_PER_DAY',
}
