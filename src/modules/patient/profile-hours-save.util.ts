import { ConflictException } from '@nestjs/common';

/** Hours balances are stored with two decimals; compare at that precision. */
export function sameHoursBalance(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) < 0.005;
}

/**
 * MED-BUG-10: the client profile form carries the hours balance it loaded,
 * which can be stale by the time it is saved (a clock-out may have deducted
 * hours in between). Writing it back would restore hours already used.
 *
 * `availableHours` from a profile save is therefore applied only when the
 * caller proves it saw the current balance (`expectedAvailableHours`).
 * Without that, the value is ignored and the add / remove / reset endpoints
 * are the way to change the balance. Returns the change to post, or null.
 */
export function resolveProfileHoursChange(
  requestedAvailableHours: number | null | undefined,
  expectedAvailableHours: number | null | undefined,
  loadCurrentBalance: () => Promise<number>,
): Promise<{ before: number; after: number } | null> {
  if (requestedAvailableHours == null || expectedAvailableHours == null) {
    return Promise.resolve(null);
  }
  return loadCurrentBalance().then((currentBalance) => {
    if (!sameHoursBalance(currentBalance, expectedAvailableHours)) {
      throw new ConflictException(
        `Available hours changed since the form was loaded (now ${Number(currentBalance).toFixed(2)}). Reload the client and try again.`,
      );
    }
    if (sameHoursBalance(currentBalance, requestedAvailableHours)) {
      return null;
    }
    return { before: currentBalance, after: requestedAvailableHours };
  });
}
