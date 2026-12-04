export enum EmailAlertFrequencyType {
  RECURRING = 'RECURRING',
  SCHEDULED = 'SCHEDULED',
}

export enum EmailAlertDeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export type RecurringFrequencyConfig = {
  frequencyConfigured?: boolean;
  startTime?: string;
  endTime?: string;
  daysOfWeek?: number[];
  intervalMinutes?: number;
  randomize?: boolean;
  randomizeMinMinutes?: number;
  randomizeMaxMinutes?: number;
  randomizeNextRunAt?: string;
  maxAttempts?: number;
  quietHours?: {
    enabled?: boolean;
    startTime?: string;
    endTime?: string;
  };
  preventDuplicates?: boolean;
};

export type ScheduledFrequencyConfig = {
  timeOfDay?: string;
  repeatType?: 'daily' | 'weekly' | 'monthly';
  daysOfWeek?: number[];
  dayOfMonth?: number;
  monthlyDays?: number[];
  monthlyLastDay?: boolean;
  maxAttempts?: number;
  quietHours?: {
    enabled?: boolean;
    startTime?: string;
    endTime?: string;
  };
  preventDuplicates?: boolean;
};

export type EmailAlertFrequencyConfig = RecurringFrequencyConfig &
  ScheduledFrequencyConfig;
