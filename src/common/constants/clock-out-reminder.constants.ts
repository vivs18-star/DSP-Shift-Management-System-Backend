export enum GeofenceDistanceUnit {
  MILES = 'MILES',
  FEET = 'FEET',
}

/** @deprecated Use GeofenceDistanceUnit */
export const ClockOutReminderDistanceUnit = GeofenceDistanceUnit;

export const DEFAULT_CLOCK_OUT_REMINDER_DISTANCE_VALUE = 0.5;
export const DEFAULT_CLOCK_OUT_REMINDER_DISTANCE_UNIT =
  GeofenceDistanceUnit.MILES;
export const DEFAULT_CLOCK_OUT_REMINDER_HOURS = 8;

/** Convert configured distance to meters for clock-out reminder comparison. */
export function geofenceDistanceToMeters(
  value: number,
  unit: GeofenceDistanceUnit,
): number {
  if (unit === GeofenceDistanceUnit.MILES) {
    return value * 1609.344;
  }
  return value * 0.3048;
}

/** Convert configured geofence distance to kilometers. */
export function geofenceDistanceToKm(
  value: number,
  unit: GeofenceDistanceUnit,
): number {
  return geofenceDistanceToMeters(value, unit) / 1000;
}

/** @deprecated Use geofenceDistanceToMeters */
export const clockOutReminderDistanceToMeters = geofenceDistanceToMeters;

export interface ClockOutReminderSettings {
  distanceValue: number;
  distanceUnit: GeofenceDistanceUnit;
  hours: number;
}

export interface ClockOutReminderSettingsInput {
  distanceValue?: number | null;
  distanceUnit?: GeofenceDistanceUnit | null;
  hours?: number | null;
}

/** User/org override fields take precedence when non-null. */
export function resolveClockOutReminderSettings(
  org: ClockOutReminderSettingsInput,
  userOverride?: ClockOutReminderSettingsInput | null,
): ClockOutReminderSettings {
  return {
    distanceValue:
      userOverride?.distanceValue ??
      org.distanceValue ??
      DEFAULT_CLOCK_OUT_REMINDER_DISTANCE_VALUE,
    distanceUnit:
      userOverride?.distanceUnit ??
      org.distanceUnit ??
      DEFAULT_CLOCK_OUT_REMINDER_DISTANCE_UNIT,
    hours: userOverride?.hours ?? org.hours ?? DEFAULT_CLOCK_OUT_REMINDER_HOURS,
  };
}
