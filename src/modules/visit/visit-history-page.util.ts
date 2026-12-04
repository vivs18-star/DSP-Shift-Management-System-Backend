import { SHIFT_STATUS } from '@common/constants';

/**
 * MED-BUG-13: the DSP history endpoints (`GET /visit` for a DSP,
 * `GET /visit/history/:clientId` and `GET /visit/updated/:after`) used to
 * return every visit with every tracking log and break joined in, which grew
 * without bound and pushed the PM2 worker past its 1400 MB restart limit.
 * They are now paged and bounded by these limits.
 */

/** Rows a DSP's own visit list returns when no `limit` is sent (offline sync). */
export const DSP_VISIT_LIST_DEFAULT_LIMIT = 500;

/** Rows the client visit history returns when no `limit` is sent. */
export const VISIT_HISTORY_DEFAULT_LIMIT = 100;

/** Hard cap on any page of the history endpoints. */
export const VISIT_HISTORY_MAX_LIMIT = 500;

/** Rows one offline-sync delta page returns, oldest change first. */
export const MODIFIED_VISITS_PAGE_LIMIT = 500;

/**
 * Tracking logs are loaded on the detail endpoint only, except for a visit
 * that is still in progress: the DSP app restores a running shift's
 * break/lunch state from them while offline.
 */
export const VISIT_STATUSES_WITH_TRACKING_LOGS: readonly string[] = [
  SHIFT_STATUS.RUNNING,
  SHIFT_STATUS.PENDING_CLOCKIN,
];

/** Relation names a client may send in `columns[]`; they are not columns. */
const VISIT_RELATION_NAMES = new Set([
  'patient',
  'dsp',
  'organization',
  'careSession',
  'shiftLogHistory',
  'breakIntervals',
]);

export type HistoryPage = { page: number; limit: number; skip: number };

export type HistoryPageMeta = {
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

function toPositiveInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  const int = Math.floor(parsed);
  return int >= 1 ? int : undefined;
}

/** Page and limit from the query, defaulted and clamped to the hard cap. */
export function resolveHistoryPage(
  input: { page?: unknown; limit?: unknown } | undefined,
  defaultLimit: number,
  maxLimit: number = VISIT_HISTORY_MAX_LIMIT,
): HistoryPage {
  const page = toPositiveInt(input?.page) ?? 1;
  const limit = Math.min(toPositiveInt(input?.limit) ?? defaultLimit, maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

export function buildHistoryPageMeta(
  total: number,
  { page, limit, skip }: HistoryPage,
  returned: number,
): HistoryPageMeta {
  return { total, page, limit, hasMore: skip + returned < total };
}

/** Drops relation names so they are not selected as plain columns. */
export function withoutRelationColumns(columns?: string[]): string[] {
  return (columns ?? []).filter(
    (column) => typeof column === 'string' && !VISIT_RELATION_NAMES.has(column),
  );
}

export function needsTrackingLogs(status: string | null | undefined): boolean {
  return !!status && VISIT_STATUSES_WITH_TRACKING_LOGS.includes(status);
}

/**
 * Watermark returned by the offline-sync delta. When the page was cut at the
 * limit the client must resume from the last change it received, not from
 * "now", or every change after the page would be skipped.
 */
export function resolveDeltaSyncedAt(
  capturedAt: string,
  visits: Array<{ updatedAt?: Date | string | null }>,
  hasMore: boolean,
): string {
  if (!hasMore || visits.length === 0) return capturedAt;
  const last = visits[visits.length - 1]?.updatedAt;
  if (!last) return capturedAt;
  const ms = new Date(last).getTime();
  return Number.isNaN(ms) ? capturedAt : new Date(ms).toISOString();
}
