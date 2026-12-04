export interface TimeRange {
  start: number;
  end: number;
}

export interface IntervalSlice {
  startedAt: Date | string;
  endedAt: Date | string | null;
}

/**
 * Compute the net billable milliseconds for a staffing interval
 * clamped to a visit window, with break ranges subtracted.
 */
export function netIntervalMs(
  interval: IntervalSlice,
  visitStart: number,
  visitEnd: number,
  breakRanges: TimeRange[],
): number {
  const iStart = Math.max(new Date(interval.startedAt).getTime(), visitStart);
  const iEnd = Math.min(
    interval.endedAt ? new Date(interval.endedAt).getTime() : visitEnd,
    visitEnd,
  );
  if (iStart >= iEnd) return 0;

  let overlapMs = iEnd - iStart;
  for (const br of breakRanges) {
    const bStart = Math.max(br.start, iStart);
    const bEnd = Math.min(br.end, iEnd);
    if (bStart < bEnd) overlapMs -= bEnd - bStart;
  }

  return Math.max(0, overlapMs);
}

/**
 * Parse break intervals into numeric ranges, filtering out invalid entries.
 */
export function toBreakRanges(
  breaks: { startedAt: Date | string; endedAt: Date | string }[],
): TimeRange[] {
  return mergeTimeRanges(
    breaks
      .map((b) => ({
        start: new Date(b.startedAt).getTime(),
        end: new Date(b.endedAt).getTime(),
      }))
      .filter((b) => b.end > b.start),
  );
}

/** Merge overlapping or touching ranges so lunch + Admin overlap is not double-counted. */
export function mergeTimeRanges(ranges: TimeRange[]): TimeRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: TimeRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}
