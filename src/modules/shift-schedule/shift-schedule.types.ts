export type ShiftScheduleFrequency =
  | 'WEEKLY'
  | 'BIWEEKLY'
  | 'DAILY'
  | 'EVERY_N_DAYS';

export interface ShiftScheduleRecurrence {
  frequency: ShiftScheduleFrequency;
  interval: number;
  daysOfWeek?: number[];
  startDate: string;
  endDate: string;
}

export const SHIFT_SCHEDULE_STATUS = {
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  ENDED: 'ENDED',
} as const;

export const SHIFT_SCHEDULE_EXCEPTION_TYPE = {
  SKIP: 'SKIP',
  RESCHEDULE: 'RESCHEDULE',
} as const;
