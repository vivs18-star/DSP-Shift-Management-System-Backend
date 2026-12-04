import { HttpException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { isUuidSegment } from '@modules/files/upload-destination.util';
import { SyncRejectionKind } from './entities/sync-rejection.entity';

export const CLIENT_VISIT_ID_UNIQUE_INDEX =
  'UQ_visits_caregiver_client_visit_id';

const GENERIC_SYNC_ERROR_REASON =
  'Server error while saving this shift. It will be retried.';

/**
 * - `saved`: persisted (or already on the server); the device marks it synced.
 * - `rejected`: business-rule rejection; retrying the same payload will not help.
 * - `failed`: unexpected server error; the device keeps the row and retries.
 */
export type BulkVisitSyncOutcome = 'saved' | 'rejected' | 'failed';

export type BulkVisitSyncResult = {
  outcome: BulkVisitSyncOutcome;
  id: string | null;
  tempId: number | string | null;
  clientVisitId: string | null;
  status: string | null;
  queuePosition: number | null;
  deduplicated?: boolean;
  httpStatus?: number | null;
  code?: string | null;
  reason?: string;
  /**
   * Present when the row was saved but follow-up work did not finish. The
   * device still treats the row as saved. The reconciler retries hours.
   */
  warning?: string;
};

export type SyncFailure = {
  kind: SyncRejectionKind;
  httpStatus: number | null;
  code: string | null;
  reason: string;
};

export function normalizeClientVisitId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return isUuidSegment(value) ? value : undefined;
}

export function describeSyncFailure(error: unknown): SyncFailure {
  if (error instanceof HttpException) {
    const httpStatus = error.getStatus();
    const body = error.getResponse();
    let reason = error.message;
    let code: string | null = null;
    if (body && typeof body === 'object') {
      const { message, code: bodyCode } = body as {
        message?: unknown;
        code?: unknown;
      };
      if (typeof message === 'string' && message.trim()) {
        reason = message;
      } else if (Array.isArray(message) && message.length) {
        reason = message.map(String).join('; ');
      }
      if (typeof bodyCode === 'string') code = bodyCode;
    }
    const isClientError = httpStatus >= 400 && httpStatus < 500;
    return {
      kind: isClientError
        ? SyncRejectionKind.REJECTED
        : SyncRejectionKind.ERROR,
      httpStatus,
      code,
      reason,
    };
  }
  return {
    kind: SyncRejectionKind.ERROR,
    httpStatus: null,
    code: null,
    reason: error instanceof Error ? error.message : String(error),
  };
}

/** Reason sent back to the device; unexpected errors are not echoed to clients. */
export function clientFacingReason(failure: SyncFailure): string {
  return failure.kind === SyncRejectionKind.REJECTED
    ? failure.reason
    : GENERIC_SYNC_ERROR_REASON;
}

/** Two concurrent uploads of the same offline visit raced on the unique index. */
export function isClientVisitIdConflict(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string; constraint?: string };
    }
  ).driverError;
  return (
    driverError?.code === '23505' &&
    driverError?.constraint === CLIENT_VISIT_ID_UNIQUE_INDEX
  );
}

export function summarizeBulkSync(results: BulkVisitSyncResult[]): {
  description: string;
  hasProblems: boolean;
} {
  const saved = results.filter((r) => r.outcome === 'saved');
  const rejected = results.filter((r) => r.outcome === 'rejected');
  const failed = results.filter((r) => r.outcome === 'failed');
  const deduplicated = saved.filter((r) => r.deduplicated).length;

  const ref = (r: BulkVisitSyncResult) =>
    r.id ?? r.clientVisitId ?? (r.tempId != null ? `temp:${r.tempId}` : '?');

  const parts = [
    `Bulk upserted ${saved.length} visits` +
      (deduplicated ? ` (${deduplicated} already on server)` : ''),
    `rejected ${rejected.length}`,
    `failed ${failed.length}`,
  ];
  let description = parts.join('; ');
  if (saved.length) description += `. Saved: ${saved.map(ref).join(', ')}`;
  if (rejected.length) {
    description += `. Rejected: ${rejected.map(ref).join(', ')}`;
  }
  if (failed.length) description += `. Failed: ${failed.map(ref).join(', ')}`;

  return { description, hasProblems: rejected.length + failed.length > 0 };
}
