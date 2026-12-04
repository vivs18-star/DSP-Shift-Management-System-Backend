/**
 * Offline break contract (RG-MOB-10).
 *
 * The device queues each break start / end with a device-generated
 * `clientRequestId` and the time it was captured. When it reconnects it sends
 * them (one by one or through `POST /offline-sync/batch`); a re-sent item is
 * recognised and answered with the original receipt instead of a duplicate.
 */
export const OFFLINE_BREAK_ACTIONS = ['BREAK_START', 'BREAK_END'] as const;

export type OfflineBreakAction = (typeof OFFLINE_BREAK_ACTIONS)[number];

export const VISIT_TRACKING_LOG_CLIENT_REQUEST_UNIQUE_INDEX =
  'UQ_visit_tracking_logs_visit_client_request_id';

/** A captured time this far past the server clock is treated as a bad clock. */
export const MAX_CLIENT_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type BreakEventReceipt = {
  /** Always `synced`: the event is on the server and the device can clear it. */
  syncStatus: 'synced';
  /** True when the server already had this event (a replayed queue item). */
  deduplicated: boolean;
  id: string;
  visitId: string;
  action: OfflineBreakAction;
  clientRequestId: string | null;
  /** The original event time the device captured (server time when omitted). */
  capturedAt: string;
  /** Whether the shift is on break once this event is applied. */
  onBreak: boolean;
};

type BreakLogLike = { status?: string; timestamp?: Date | string };

function sortedBreakLogs(logs: BreakLogLike[]): BreakLogLike[] {
  return logs
    .filter(
      (log) =>
        (log.status === 'BREAK_START' || log.status === 'BREAK_END') &&
        log.timestamp,
    )
    .sort(
      (a, b) =>
        new Date(a.timestamp as Date | string).getTime() -
        new Date(b.timestamp as Date | string).getTime(),
    );
}

/** True when the latest break log of the shift is an unmatched BREAK_START. */
export function isOnBreak(logs: BreakLogLike[]): boolean {
  const breakLogs = sortedBreakLogs(logs);
  return breakLogs[breakLogs.length - 1]?.status === 'BREAK_START';
}

/**
 * Checks that break starts and ends alternate in time order (start, end,
 * start, ...). Returns a client-facing reason when they do not, else null.
 * An open break at the end is allowed: the shift is still on break.
 */
export function findBreakSequenceError(logs: BreakLogLike[]): string | null {
  let onBreak = false;
  for (const log of sortedBreakLogs(logs)) {
    if (log.status === 'BREAK_START') {
      if (onBreak) {
        return 'End the active break before starting another break.';
      }
      onBreak = true;
    } else {
      if (!onBreak) return 'Break must be started before ending.';
      onBreak = false;
    }
  }
  return null;
}

/**
 * Resolves the event time from the device-captured value. Missing or invalid
 * values fall back to `now`; values from a clock running ahead are rejected by
 * the caller.
 */
export function resolveCapturedAt(
  raw: string | Date | null | undefined,
  now: Date = new Date(),
): Date {
  if (!raw) return now;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? now : parsed;
}
