import { GeofenceDistanceUnit } from '@common/constants/clock-out-reminder.constants';
import { DEFAULT_GEOFENCE_RADIUS_KM } from '@common/constants/geofence.constants';

import {
  collectPatientGeofencePoints,
  haversineDistanceKm,
  isInsideGeofenceNet,
  isPlausibleGpsCoordinate,
  nearestGeofenceNetPoint,
  resolveEffectiveGeofenceRadiusKm,
} from './geofence-net.util';

describe('geofence-net.util', () => {
  const home = { lat: 40.0, lng: -74.0, label: 'Home' };
  const school = { lat: 40.04, lng: -74.0, label: 'School' };

  it('rejects null-island and out-of-range GPS', () => {
    expect(isPlausibleGpsCoordinate(0, 0)).toBe(false);
    expect(isPlausibleGpsCoordinate(0.001, -0.001)).toBe(false);
    expect(isPlausibleGpsCoordinate(91, -74)).toBe(false);
    expect(isPlausibleGpsCoordinate(40, -74)).toBe(true);
  });

  it('collects the primary pin and labeled safe zones', () => {
    expect(
      collectPatientGeofencePoints({
        patientLatitude: '40',
        patientLongitude: '-74',
        safeZones: [
          { label: 'School', latitude: 40.04, longitude: -74 },
          { label: 'Broken', latitude: null, longitude: -74 },
          { label: 'NullIsland', latitude: 0, longitude: 0 },
        ],
      }),
    ).toEqual([
      { lat: 40, lng: -74, label: 'Primary' },
      { lat: 40.04, lng: -74, label: 'School' },
    ]);
  });

  it('treats overlapping circles as one safe net', () => {
    const points = [home, school];
    const radiusKm = 3;
    const between = { lat: 40.02, lng: -74.0 };

    expect(
      haversineDistanceKm(home.lat, home.lng, school.lat, school.lng),
    ).toBeGreaterThan(2);
    expect(
      isInsideGeofenceNet(between.lat, between.lng, points, radiusKm),
    ).toBe(true);
    expect(isInsideGeofenceNet(41, -74, points, radiusKm)).toBe(false);
  });

  it('reports the nearest labeled zone', () => {
    const nearest = nearestGeofenceNetPoint(40.039, -74, [home, school]);
    expect(nearest?.point.label).toBe('School');
  });
});

describe('resolveEffectiveGeofenceRadiusKm', () => {
  const org = {
    geofenceTolerance: 328.084,
    geofenceToleranceUnit: GeofenceDistanceUnit.FEET,
  };

  it('uses the org geofence when the DSP has no override', () => {
    expect(resolveEffectiveGeofenceRadiusKm(org)).toBeCloseTo(0.1, 5);
    expect(resolveEffectiveGeofenceRadiusKm(org, null)).toBeCloseTo(0.1, 5);
  });

  it('switches to the DSP geofence when it is larger than the org', () => {
    expect(
      resolveEffectiveGeofenceRadiusKm(org, {
        clockOutReminderDistanceValue: 0.5,
        clockOutReminderDistanceUnit: GeofenceDistanceUnit.MILES,
      }),
    ).toBeCloseTo(0.804672, 5);
  });

  it('keeps the org geofence when it is larger than the DSP area', () => {
    expect(
      resolveEffectiveGeofenceRadiusKm(org, {
        clockOutReminderDistanceValue: 50,
        clockOutReminderDistanceUnit: GeofenceDistanceUnit.FEET,
      }),
    ).toBeCloseTo(0.1, 5);
  });

  it('falls back when org settings are missing', () => {
    expect(resolveEffectiveGeofenceRadiusKm(null)).toBe(
      DEFAULT_GEOFENCE_RADIUS_KM,
    );
  });
});
