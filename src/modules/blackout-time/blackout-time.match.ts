import { BlackoutTime } from './entities/blackout-time.entity';

export type PatientBlackoutContext = {
  id: string;
  county: string | null;
  school: string | null;
  address: string | null;
};

/** Extract city from composed address: "street, City, State ZIP, Country" */
export function extractCityFromAddress(
  address: string | null | undefined,
): string {
  if (!address?.trim()) return '';
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 4) return parts[parts.length - 3] ?? '';
  if (parts.length === 3) return parts[1] ?? '';
  return '';
}

function normalizeTimeToMinutes(value: string): number {
  const [h = '0', m = '0'] = value.slice(0, 8).split(':');
  return Number(h) * 60 + Number(m);
}

function toDateOnlyIso(date: Date): string {
  const y = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/** `date` columns can come back as a string or a Date depending on the driver. */
function normalizeDateOnly(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return toDateOnlyIso(value);
  return String(value).slice(0, 10);
}

/** Callers hand us whatever the visit payload held, which may be an ISO string. */
export function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function listIncludes(
  list: string[],
  value: string | null | undefined,
): boolean {
  if (!value?.trim()) return false;
  const needle = value.trim().toLowerCase();
  return list.some((item) => item.trim().toLowerCase() === needle);
}

export function doesBlackoutApplyToPatient(
  blackout: BlackoutTime,
  patient: PatientBlackoutContext,
): boolean {
  if (!blackout.applyToAllClients) {
    const ids = blackout.clientIds ?? [];
    if (ids.length > 0 && !ids.includes(patient.id)) {
      return false;
    }
    if (ids.length === 0) {
      const hasGeo =
        (blackout.counties?.length ?? 0) > 0 ||
        (blackout.cities?.length ?? 0) > 0 ||
        (blackout.schools?.length ?? 0) > 0;
      if (!hasGeo) return false;
    }
  }

  if ((blackout.counties?.length ?? 0) > 0) {
    if (!listIncludes(blackout.counties, patient.county)) return false;
  }

  if ((blackout.cities?.length ?? 0) > 0) {
    const city = extractCityFromAddress(patient.address);
    if (!listIncludes(blackout.cities, city)) return false;
  }

  if ((blackout.schools?.length ?? 0) > 0) {
    if (!listIncludes(blackout.schools, patient.school)) return false;
  }

  return true;
}

export function isBlackoutActiveAt(
  blackout: BlackoutTime,
  rawAt: Date,
): boolean {
  if (!blackout.isActive) return false;

  const at = toDate(rawAt);
  const dateIso = toDateOnlyIso(at);
  const startDate = normalizeDateOnly(blackout.startDate);
  const endDate = normalizeDateOnly(blackout.endDate);
  if (startDate && dateIso < startDate) return false;
  if (endDate && dateIso > endDate) return false;

  const days = (blackout.daysOfWeek ?? []).map(Number).filter(Number.isInteger);
  // No weekday selection means the window applies every day of the range.
  if (days.length > 0 && !days.includes(at.getDay())) {
    return false;
  }

  const minutes = at.getHours() * 60 + at.getMinutes();
  const start = normalizeTimeToMinutes(String(blackout.startTime));
  const end = normalizeTimeToMinutes(String(blackout.endTime));
  if (start === end) return true;
  if (start < end) {
    return minutes >= start && minutes < end;
  }
  // Overnight window
  return minutes >= start || minutes < end;
}

export function findAllActiveBlackoutsForPatient(
  blackouts: BlackoutTime[],
  patient: PatientBlackoutContext,
  at: Date,
): BlackoutTime[] {
  // Stable order so overlapping rules always pick the same "primary" blackout.
  const sorted = [...blackouts].sort((a, b) => {
    const byCreated =
      new Date(a.createdAt ?? 0).getTime() -
      new Date(b.createdAt ?? 0).getTime();
    if (byCreated !== 0) return byCreated;
    return String(a.id).localeCompare(String(b.id));
  });

  return sorted.filter(
    (blackout) =>
      isBlackoutActiveAt(blackout, at) &&
      doesBlackoutApplyToPatient(blackout, patient),
  );
}

export function findActiveBlackoutForPatient(
  blackouts: BlackoutTime[],
  patient: PatientBlackoutContext,
  at: Date,
): BlackoutTime | null {
  return findAllActiveBlackoutsForPatient(blackouts, patient, at)[0] ?? null;
}
