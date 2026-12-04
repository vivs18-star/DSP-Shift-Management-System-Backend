export enum CompletedShiftsLockUnit {
  MINUTES = 'MINUTES',
  HOURS = 'HOURS',
  DAYS = 'DAYS',
}

const LOCK_UNITS = new Set<string>(Object.values(CompletedShiftsLockUnit));

function isCompletedShiftsLockUnit(
  unit: CompletedShiftsLockUnit | string,
): unit is CompletedShiftsLockUnit {
  return LOCK_UNITS.has(unit);
}

export function completedShiftLockDurationMs(
  value: number | null | undefined,
  unit: CompletedShiftsLockUnit | string | null | undefined,
): number | null {
  if (
    value == null ||
    value <= 0 ||
    !unit ||
    !isCompletedShiftsLockUnit(unit)
  ) {
    return null;
  }

  switch (unit) {
    case CompletedShiftsLockUnit.MINUTES:
      return value * 60 * 1000;
    case CompletedShiftsLockUnit.HOURS:
      return value * 60 * 60 * 1000;
    case CompletedShiftsLockUnit.DAYS:
      return value * 24 * 60 * 60 * 1000;
    default:
      return null;
  }
}

export function isCompletedShiftLocked(
  submittedAt: Date | string | null | undefined,
  value: number | null | undefined,
  unit: CompletedShiftsLockUnit | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!submittedAt) return false;

  const durationMs = completedShiftLockDurationMs(value, unit);
  if (durationMs == null) return false;

  const submittedMs = new Date(submittedAt).getTime();
  if (Number.isNaN(submittedMs)) return false;

  return now.getTime() >= submittedMs + durationMs;
}
