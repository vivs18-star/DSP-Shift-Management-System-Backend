/** Fallback radius when organization geofence settings are missing. */
export const DEFAULT_GEOFENCE_RADIUS_KM = 0.5;

/** Max labeled locations in a client safe-zone net (excluding the primary address). */
export const MAX_PATIENT_SAFE_ZONES = 5;

/** How often a running shift re-checks GPS against the client safe net. */
export const SAFE_ZONE_LOCATION_CHECK_MS = 5 * 60 * 1000;

/**
 * Distances beyond this are almost always bad GPS / bad client pins
 * (e.g. 0,0 or wrong hemisphere), not real clock-in violations.
 * Skip creating GEO_FENCE_VIOLATION action items above this threshold.
 */
export const MAX_PLAUSIBLE_GEOFENCE_VIOLATION_KM = 200;
