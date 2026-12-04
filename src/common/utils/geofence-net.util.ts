import {
  GeofenceDistanceUnit,
  geofenceDistanceToKm,
} from '@common/constants/clock-out-reminder.constants';
import { DEFAULT_GEOFENCE_RADIUS_KM } from '@common/constants/geofence.constants';

export type GeofenceNetPoint = {
  lat: number;
  lng: number;
  label?: string;
};

export type OrgGeofenceRadiusSource = {
  geofenceTolerance?: number | string | null;
  geofenceToleranceUnit?: string | null;
};

/** DSP-level geofence / "safe area" stored as the clock-out reminder override. */
export type DspGeofenceRadiusSource = {
  clockOutReminderDistanceValue?: number | string | null;
  clockOutReminderDistanceUnit?: string | null;
};

export type PatientGeofenceSource = {
  patientLatitude?: number | string | null;
  patientLongitude?: number | string | null;
  safeZones?: Array<{
    label?: string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
  }> | null;
};

const toFiniteNumber = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Reject missing/placeholder GPS (null island) and out-of-range values. */
export function isPlausibleGpsCoordinate(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) return false;
  return true;
}

/** Haversine distance in kilometers. */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Primary client pin plus labeled safe zones. A DSP is inside the net when
 * they are within the geofence radius of any of these points.
 */
export function collectPatientGeofencePoints(
  patient: PatientGeofenceSource | null | undefined,
): GeofenceNetPoint[] {
  if (!patient) return [];

  const points: GeofenceNetPoint[] = [];
  const primaryLat = toFiniteNumber(patient.patientLatitude);
  const primaryLng = toFiniteNumber(patient.patientLongitude);
  if (
    primaryLat != null &&
    primaryLng != null &&
    isPlausibleGpsCoordinate(primaryLat, primaryLng)
  ) {
    points.push({ lat: primaryLat, lng: primaryLng, label: 'Primary' });
  }

  for (const zone of patient.safeZones ?? []) {
    const lat = toFiniteNumber(zone.latitude);
    const lng = toFiniteNumber(zone.longitude);
    if (lat == null || lng == null) continue;
    if (!isPlausibleGpsCoordinate(lat, lng)) continue;
    points.push({
      lat,
      lng,
      label: zone.label?.trim() || undefined,
    });
  }

  return points;
}

export function nearestGeofenceNetPoint(
  lat: number,
  lng: number,
  points: GeofenceNetPoint[],
): { point: GeofenceNetPoint; distanceKm: number } | null {
  if (points.length === 0) return null;

  let nearest = points[0];
  let minKm = haversineDistanceKm(lat, lng, nearest.lat, nearest.lng);
  for (let i = 1; i < points.length; i += 1) {
    const distanceKm = haversineDistanceKm(
      lat,
      lng,
      points[i].lat,
      points[i].lng,
    );
    if (distanceKm < minKm) {
      minKm = distanceKm;
      nearest = points[i];
    }
  }
  return { point: nearest, distanceKm: minKm };
}

/** True when the coordinate falls inside any circle in the net. */
export function isInsideGeofenceNet(
  lat: number,
  lng: number,
  points: GeofenceNetPoint[],
  radiusKm: number,
): boolean {
  const nearest = nearestGeofenceNetPoint(lat, lng, points);
  if (!nearest) return false;
  return nearest.distanceKm <= radiusKm;
}

function radiusKmFromValueUnit(value: unknown, unit: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  if (
    unit !== GeofenceDistanceUnit.MILES &&
    unit !== GeofenceDistanceUnit.FEET
  ) {
    return null;
  }
  return geofenceDistanceToKm(parsed, unit);
}

/**
 * Safe-net radius is the larger of the org geofence and the DSP's own geofence.
 * If the DSP has no override, the org geofence is used.
 */
export function resolveEffectiveGeofenceRadiusKm(
  org?: OrgGeofenceRadiusSource | null,
  dspOverride?: DspGeofenceRadiusSource | null,
  fallbackKm = DEFAULT_GEOFENCE_RADIUS_KM,
): number {
  const orgKm =
    radiusKmFromValueUnit(org?.geofenceTolerance, org?.geofenceToleranceUnit) ??
    fallbackKm;
  const dspKm = radiusKmFromValueUnit(
    dspOverride?.clockOutReminderDistanceValue,
    dspOverride?.clockOutReminderDistanceUnit,
  );
  if (dspKm != null && dspKm > orgKm) return dspKm;
  return orgKm;
}
