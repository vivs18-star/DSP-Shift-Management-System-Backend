import {
  OfflineSyncActionType,
  OfflineSyncComplianceStatus,
  TIME_TRACKING_ACTION_TYPES,
} from './entities/offline-sync-action.entity';
import { VisitBreakType } from '@modules/visit/entities/visit-break-interval.entity';
import { isUuidSegment } from '@modules/files/upload-destination.util';

export const DEFAULT_OFFLINE_SYNC_MAX_DRIFT_MINUTES = 5;
export const OFFLINE_SYNC_MAX_RETRIES = 10;
const BASE_RETRY_DELAY_MS = 30 * 1000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export function getOfflineSyncMaxDriftMs(): number {
  const raw = process.env.OFFLINE_SYNC_MAX_DRIFT_MINUTES;
  const parsed = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  const minutes =
    Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : DEFAULT_OFFLINE_SYNC_MAX_DRIFT_MINUTES;
  return minutes * MINUTE_MS;
}

/** Thrown when server state differs from what the offline action was based on. */
export class OfflineSyncConflictError extends Error {
  constructor(
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'OfflineSyncConflictError';
  }
}

/** Thrown for payloads that can never be applied; retrying will not help. */
export class OfflineSyncInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineSyncInvalidError';
  }
}

/** Thrown when the action cannot be applied yet (e.g. its visit has not synced). */
export class OfflineSyncNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineSyncNotReadyError';
  }
}

export interface ClockInPayload {
  clientId: string;
  occurredAt: Date;
  latitude?: number;
  longitude?: number;
  address?: string;
  serviceType?: string;
}

export interface ClockOutPayload {
  occurredAt: Date;
}

export interface BreakPayload {
  type: VisitBreakType;
  startedAt: Date;
  endedAt: Date;
  startLatitude?: string;
  startLongitude?: string;
  endLatitude?: string;
  endLongitude?: string;
}

export interface IncidentPayload {
  details: string;
  occurredAt?: Date;
  defaultOccurredAt?: Date;
  location?: string;
  originalLocation?: string;
}

type RawPayload = Record<string, unknown>;

function asRecord(payload: unknown): RawPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new OfflineSyncInvalidError('payload must be an object');
  }
  return payload as RawPayload;
}

function requireDate(raw: RawPayload, field: string): Date {
  const value = optionalDate(raw, field);
  if (!value) throw new OfflineSyncInvalidError(`${field} is required`);
  return value;
}

function optionalDate(raw: RawPayload, field: string): Date | undefined {
  const value = raw[field];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new OfflineSyncInvalidError(`${field} must be an ISO date`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new OfflineSyncInvalidError(`${field} must be an ISO date`);
  }
  return date;
}

function optionalString(raw: RawPayload, field: string): string | undefined {
  const value = raw[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new OfflineSyncInvalidError(`${field} must be a string`);
  }
  const text = String(value).trim();
  return text || undefined;
}

function optionalNumber(raw: RawPayload, field: string): number | undefined {
  const value = raw[field];
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new OfflineSyncInvalidError(`${field} must be a number`);
  }
  return num;
}

export function parseClockInPayload(payload: unknown): ClockInPayload {
  const raw = asRecord(payload);
  const clientId = raw.clientId;
  if (!isUuidSegment(clientId)) {
    throw new OfflineSyncInvalidError('clientId must be a UUID');
  }
  return {
    clientId,
    occurredAt: requireDate(raw, 'occurredAt'),
    latitude: optionalNumber(raw, 'latitude'),
    longitude: optionalNumber(raw, 'longitude'),
    address: optionalString(raw, 'address'),
    serviceType: optionalString(raw, 'serviceType'),
  };
}

export function parseClockOutPayload(payload: unknown): ClockOutPayload {
  return { occurredAt: requireDate(asRecord(payload), 'occurredAt') };
}

export function parseBreakPayload(payload: unknown): BreakPayload {
  const raw = asRecord(payload);
  const type = (optionalString(raw, 'type') ?? VisitBreakType.BREAK)
    .toUpperCase()
    .trim() as VisitBreakType;
  if (!Object.values(VisitBreakType).includes(type)) {
    throw new OfflineSyncInvalidError(
      `type must be one of ${Object.values(VisitBreakType).join(', ')}`,
    );
  }
  const startedAt = requireDate(raw, 'startedAt');
  const endedAt = requireDate(raw, 'endedAt');
  if (endedAt.getTime() <= startedAt.getTime()) {
    throw new OfflineSyncInvalidError('endedAt must be after startedAt');
  }
  return {
    type,
    startedAt,
    endedAt,
    startLatitude: optionalString(raw, 'startLatitude'),
    startLongitude: optionalString(raw, 'startLongitude'),
    endLatitude: optionalString(raw, 'endLatitude'),
    endLongitude: optionalString(raw, 'endLongitude'),
  };
}

export function parseIncidentPayload(payload: unknown): IncidentPayload {
  const raw = asRecord(payload);
  const details = optionalString(raw, 'details');
  if (!details) throw new OfflineSyncInvalidError('details is required');
  return {
    details,
    occurredAt: optionalDate(raw, 'occurredAt'),
    defaultOccurredAt: optionalDate(raw, 'defaultOccurredAt'),
    location: optionalString(raw, 'location'),
    originalLocation: optionalString(raw, 'originalLocation'),
  };
}

/** Validates a payload for its action type; throws OfflineSyncInvalidError. */
export function validateOfflineActionPayload(
  actionType: OfflineSyncActionType,
  payload: unknown,
): void {
  switch (actionType) {
    case OfflineSyncActionType.CLOCK_IN:
      parseClockInPayload(payload);
      return;
    case OfflineSyncActionType.CLOCK_OUT:
      parseClockOutPayload(payload);
      return;
    case OfflineSyncActionType.BREAK:
      parseBreakPayload(payload);
      return;
    case OfflineSyncActionType.INCIDENT:
      parseIncidentPayload(payload);
      return;
    default:
      throw new OfflineSyncInvalidError('Unsupported action type');
  }
}

export function isTimeTrackingAction(type: OfflineSyncActionType): boolean {
  return TIME_TRACKING_ACTION_TYPES.includes(type);
}

/** Offline time records need EVV / payer confirmation before they are official. */
export function initialCompliance(type: OfflineSyncActionType): {
  complianceStatus: OfflineSyncComplianceStatus;
  official: boolean;
} {
  return isTimeTrackingAction(type)
    ? {
        complianceStatus: OfflineSyncComplianceStatus.PENDING_REVIEW,
        official: false,
      }
    : {
        complianceStatus: OfflineSyncComplianceStatus.NOT_REQUIRED,
        official: false,
      };
}

/** A device clock far ahead of the server cannot be trusted for time records. */
export function assertNotFromFuture(
  occurredAt: Date,
  serverReceivedAt: Date,
  maxDriftMs: number,
  field = 'occurredAt',
): void {
  if (occurredAt.getTime() > serverReceivedAt.getTime() + maxDriftMs) {
    throw new OfflineSyncConflictError(
      `${field} is later than the server time by more than the allowed drift`,
      {
        field,
        clientValue: occurredAt.toISOString(),
        serverReceivedAt: serverReceivedAt.toISOString(),
        maxDriftMinutes: maxDriftMs / MINUTE_MS,
      },
    );
  }
}

export function withinDrift(
  a: Date | string | null | undefined,
  b: Date | string | null | undefined,
  maxDriftMs: number,
): boolean {
  if (!a || !b) return false;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) <= maxDriftMs;
}

export interface ExistingTimeValue {
  field: string;
  serverValue: Date | string | null | undefined;
}

/**
 * Compares a value already on the server with the offline one.
 * Returns true when they match (the action was already applied), throws a
 * conflict when they differ, and returns false when the server has no value.
 */
export function reconcileExistingTime(
  existing: ExistingTimeValue,
  clientValue: Date,
  maxDriftMs: number,
): boolean {
  if (!existing.serverValue) return false;
  if (withinDrift(existing.serverValue, clientValue, maxDriftMs)) return true;
  throw new OfflineSyncConflictError(
    `Server already has a different ${existing.field} for this visit`,
    {
      field: existing.field,
      serverValue: new Date(existing.serverValue).toISOString(),
      clientValue: clientValue.toISOString(),
      maxDriftMinutes: maxDriftMs / MINUTE_MS,
    },
  );
}

export interface BreakRange {
  id?: string;
  type?: string;
  startedAt: Date | string;
  endedAt: Date | string;
}

/**
 * Returns the identical existing break (already applied) or null; throws a
 * conflict when the offline break overlaps a different break.
 */
export function reconcileBreak(
  existing: BreakRange[],
  incoming: BreakPayload,
  maxDriftMs: number,
): BreakRange | null {
  for (const row of existing) {
    if (
      row.type === incoming.type &&
      withinDrift(row.startedAt, incoming.startedAt, maxDriftMs) &&
      withinDrift(row.endedAt, incoming.endedAt, maxDriftMs)
    ) {
      return row;
    }
  }
  const start = incoming.startedAt.getTime();
  const end = incoming.endedAt.getTime();
  const overlapping = existing.find(
    (row) =>
      new Date(row.startedAt).getTime() < end &&
      new Date(row.endedAt).getTime() > start,
  );
  if (overlapping) {
    throw new OfflineSyncConflictError(
      'Break overlaps a different break already recorded on the server',
      {
        field: 'break',
        serverValue: {
          id: overlapping.id ?? null,
          type: overlapping.type ?? null,
          startedAt: new Date(overlapping.startedAt).toISOString(),
          endedAt: new Date(overlapping.endedAt).toISOString(),
        },
        clientValue: {
          type: incoming.type,
          startedAt: incoming.startedAt.toISOString(),
          endedAt: incoming.endedAt.toISOString(),
        },
      },
    );
  }
  return null;
}

/** Exponential backoff; null once retries are exhausted (needs a person). */
export function computeNextRetryAt(
  retryCount: number,
  now: Date,
): Date | null {
  if (retryCount >= OFFLINE_SYNC_MAX_RETRIES) return null;
  const delay = Math.min(
    BASE_RETRY_DELAY_MS * 2 ** Math.max(0, retryCount),
    MAX_RETRY_DELAY_MS,
  );
  return new Date(now.getTime() + delay);
}
