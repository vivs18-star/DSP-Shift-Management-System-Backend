import { BadRequestException } from '@nestjs/common';

/**
 * Concurrent clock-in slots follow the client care toggles.
 * 1:1 (both off) → 1, 2:1 on → 2, 3:1 on → 3.
 * Overlap beyond that cap is soft-flagged for admin review —
 * callers must not hard-block DSP clock-out on this signal alone.
 */
export const DEFAULT_MAX_CONCURRENT_CLIENT_SLOTS = 1;

export function maxConcurrentSlotsForClient(
  patient?: {
    allowTwoToOneCare?: boolean | null;
    allowThreeToOneCare?: boolean | null;
  } | null,
): number {
  if (patient?.allowThreeToOneCare) return 3;
  if (patient?.allowTwoToOneCare) return 2;
  return DEFAULT_MAX_CONCURRENT_CLIENT_SLOTS;
}

/**
 * HIGH-BUG-06: a clock-out at or before the clock-in is never valid. It used
 * to be saved and produced a zero (or negative) duration the hours reconciler
 * retried forever. Missing or unparseable values are left to other checks.
 */
export function assertEndAfterStart(
  startedAt: Date | string | null | undefined,
  endedAt: Date | string | null | undefined,
): void {
  if (!startedAt || !endedAt) return;
  const startMs = new Date(startedAt).getTime();
  const endMs = new Date(endedAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return;
  if (endMs <= startMs) {
    throw new BadRequestException(
      'Clock-out time must be after the clock-in time.',
    );
  }
}

export function evaluateClientTimeOverlap(
  overlapCount: number,
  maxConcurrentSlots: number = DEFAULT_MAX_CONCURRENT_CLIENT_SLOTS,
): { hasOverlap: boolean } {
  return { hasOverlap: overlapCount >= maxConcurrentSlots };
}
