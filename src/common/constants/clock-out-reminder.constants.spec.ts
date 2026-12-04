import {
  DEFAULT_CLOCK_OUT_REMINDER_HOURS,
  GeofenceDistanceUnit,
  geofenceDistanceToMeters,
  resolveClockOutReminderSettings,
} from '@common/constants/clock-out-reminder.constants';

describe('geofenceDistanceToMeters', () => {
  it('converts miles to meters', () => {
    expect(geofenceDistanceToMeters(1, GeofenceDistanceUnit.MILES)).toBeCloseTo(
      1609.344,
      2,
    );
  });

  it('converts feet to meters', () => {
    expect(
      geofenceDistanceToMeters(100, GeofenceDistanceUnit.FEET),
    ).toBeCloseTo(30.48, 2);
  });
});

describe('resolveClockOutReminderSettings', () => {
  it('uses company defaults when no user override exists', () => {
    expect(
      resolveClockOutReminderSettings({
        distanceValue: 1,
        distanceUnit: GeofenceDistanceUnit.MILES,
        hours: 10,
      }),
    ).toEqual({
      distanceValue: 1,
      distanceUnit: GeofenceDistanceUnit.MILES,
      hours: 10,
    });
  });

  it('prefers user override values over company settings', () => {
    expect(
      resolveClockOutReminderSettings(
        {
          distanceValue: 1,
          distanceUnit: GeofenceDistanceUnit.MILES,
          hours: 10,
        },
        {
          distanceValue: 500,
          distanceUnit: GeofenceDistanceUnit.FEET,
          hours: 6,
        },
      ),
    ).toEqual({
      distanceValue: 500,
      distanceUnit: GeofenceDistanceUnit.FEET,
      hours: 6,
    });
  });

  it('falls back to defaults for missing org values', () => {
    expect(resolveClockOutReminderSettings({})).toEqual({
      distanceValue: 0.5,
      distanceUnit: GeofenceDistanceUnit.MILES,
      hours: DEFAULT_CLOCK_OUT_REMINDER_HOURS,
    });
  });
});
