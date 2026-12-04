import { randomUUID } from 'crypto';
import moment from 'moment-timezone';
import { SHIFT_STATUS } from '@common/constants';
import type { BulkUpsertItemDto } from '@modules/shift-care-plan/dto/bulk-upsert-snapshot.dto';
import type { BulkUpsertSnapshotDto } from '@modules/shift-care-plan/dto/bulk-upsert-snapshot.dto';
import { CreateVisitDto } from '@modules/visit/dto/create-visit.dto';
import {
  CarePlanFrequencyKind,
  CarePlanLabelItem,
} from './entities/patient.entity';
import type {
  ExtractedShiftFormField,
  ShiftFormExtractionResponse,
} from '@modules/ai-assist/shift-summary.types';
import {
  hashCarePlanLabels,
  normalizeCarePlanLabelsForDefinition,
} from './shift-form-definition.builder';

const STANDARD_SCALAR_KEYS = new Set([
  'date',
  'start_time',
  'end_time',
  'total_hours',
  'lunch',
  'break',
  'location',
  'notes',
  'attestation',
  'attestation_name',
  'signature_present',
  'date_signed',
]);

export type ShiftFormVisitMappingResult = {
  visitData: CreateVisitDto;
  snapshot: BulkUpsertSnapshotDto;
  missingRequired: string[];
  reviewWarnings: string[];
};

function fieldMap(
  fields: ExtractedShiftFormField[],
): Map<string, ExtractedShiftFormField> {
  return new Map(fields.map((field) => [field.key, field]));
}

function readScalar(
  map: Map<string, ExtractedShiftFormField>,
  key: string,
  overrides?: Record<string, unknown>,
): unknown {
  if (overrides && key in overrides) {
    return overrides[key];
  }
  const field = map.get(key);
  if (!field) {
    return null;
  }
  const isManual = field.source === 'manual';
  if (field.state !== 'observed' && !isManual) {
    return null;
  }
  return field.value;
}

export function normalizeDateString(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  const iso = moment(value, 'YYYY-MM-DD', true);
  if (iso.isValid()) return iso.format('YYYY-MM-DD');
  const us = moment(value, 'MM/DD/YYYY', true);
  if (us.isValid()) return us.format('YYYY-MM-DD');
  const loose = moment(value, ['M/D/YYYY', 'MMM D, YYYY'], true);
  if (loose.isValid()) return loose.format('YYYY-MM-DD');
  return null;
}

export function resolveShiftFormTimezone(timezone?: string | null): string {
  const candidate = timezone?.trim();
  if (candidate && moment.tz.zone(candidate)) {
    return candidate;
  }
  return 'UTC';
}

type ShiftLogPayload = {
  latitude?: number;
  longitude?: number;
  ipAddress?: string;
  status: string;
  timestamp: string;
};

type IntervalEntry = {
  startTime: string;
  endTime: string;
};

const INTERVAL_FIELD_KEYS = ['lunch', 'break'] as const;

function readIntervalEntries(
  map: Map<string, ExtractedShiftFormField>,
  key: 'lunch' | 'break',
): IntervalEntry[] {
  const field = map.get(key);
  const raw = field?.values?.entries;
  if (!Array.isArray(raw)) return [];

  const entries: IntervalEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const startTime =
      typeof record.startTime === 'string' ? record.startTime.trim() : '';
    const endTime =
      typeof record.endTime === 'string' ? record.endTime.trim() : '';
    if (!startTime && !endTime) continue;
    entries.push({ startTime, endTime });
  }
  return entries;
}

function validateBasicIntervalEntries(
  entries: IntervalEntry[],
): string | null {
  for (const entry of entries) {
    if (!entry.startTime.trim() || !entry.endTime.trim()) {
      return 'Each lunch/break entry must include a start time and end time.';
    }
    const startedAt = entry.startTime.trim();
    const endedAt = entry.endTime.trim();
    const startMatch = /^(\d{1,2}):(\d{2})$/.exec(startedAt);
    const endMatch = /^(\d{1,2}):(\d{2})$/.exec(endedAt);
    if (!startMatch || !endMatch) {
      return 'Enter valid lunch/break times in HH:MM format.';
    }
    const startMinutes = Number(startMatch[1]) * 60 + Number(startMatch[2]);
    const endMinutes = Number(endMatch[1]) * 60 + Number(endMatch[2]);
    if (endMinutes <= startMinutes) {
      return 'Lunch/break end time must be after start time for each entry.';
    }
  }
  return null;
}

function parseIntervalEntriesFromValueText(value: unknown): IntervalEntry[] {
  if (value == null) return [];
  const text = String(value).trim();
  if (!text) return [];

  const pattern =
    /(\d{1,2}:\d{2})\s*(?:[–—-]|\bto\b)\s*(\d{1,2}:\d{2})/gi;
  const entries: IntervalEntry[] = [];
  for (const match of text.matchAll(pattern)) {
    const normalize = (time: string) => {
      const parts = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
      if (!parts) return time.trim();
      return `${parts[1].padStart(2, '0')}:${parts[2]}`;
    };
    entries.push({
      startTime: normalize(match[1]),
      endTime: normalize(match[2]),
    });
  }
  return entries;
}

function isDurationOnlyIntervalValue(value: unknown): boolean {
  if (value == null) return false;
  const text = String(value).trim().toLowerCase();
  if (!text) return false;
  if (parseIntervalEntriesFromValueText(value).length > 0) return false;
  return /(\d+(?:\.\d+)?)\s*(min(?:ute)?s?|hrs?|hours?)\b/.test(text);
}

export function validateIntervalFieldFormats(
  map: Map<string, ExtractedShiftFormField>,
): Record<'lunch' | 'break', string | undefined> {
  const errors: Record<'lunch' | 'break', string | undefined> = {
    lunch: undefined,
    break: undefined,
  };
  const formatMessage =
    'Enter start and end times in this format (e.g. 08:49 – 08:59). Use the edit button to add time ranges.';

  for (const key of INTERVAL_FIELD_KEYS) {
    const field = map.get(key);
    if (!field) continue;
    if (readIntervalEntries(map, key).length > 0) continue;
    const value = String(field.value ?? '').trim();
    if (!value) continue;
    if (parseIntervalEntriesFromValueText(value).length > 0) continue;
    errors[key] = formatMessage;
  }

  return errors;
}

export function validatePauseIntervalsWithinShift(params: {
  dateStr: string;
  timezone: string;
  startedAt: Date;
  endedAt: Date;
  map: Map<string, ExtractedShiftFormField>;
}): Record<'lunch' | 'break', string | undefined> {
  const errors: Record<'lunch' | 'break', string | undefined> = {
    lunch: undefined,
    break: undefined,
  };
  const outsideShiftMessage =
    'Lunch and break times must fall within the shift start and end times.';

  Object.assign(errors, validateIntervalFieldFormats(params.map));
  if (errors.lunch || errors.break) {
    return errors;
  }

  for (const key of INTERVAL_FIELD_KEYS) {
    const entries = [
      ...readIntervalEntries(params.map, key),
      ...parseIntervalEntriesFromValueText(
        params.map.get(key)?.value ?? null,
      ),
    ];
    if (entries.length === 0) continue;

    const basicError = validateBasicIntervalEntries(entries);
    if (basicError) {
      errors[key] = basicError;
      continue;
    }

    for (const entry of entries) {
      const pauseStart = parseTimeOnDate(
        params.dateStr,
        entry.startTime,
        params.timezone,
      );
      const pauseEnd = parseTimeOnDate(
        params.dateStr,
        entry.endTime,
        params.timezone,
      );
      if (!pauseStart || !pauseEnd) continue;
      if (pauseStart < params.startedAt || pauseEnd > params.endedAt) {
        errors[key] = outsideShiftMessage;
        break;
      }
    }
  }

  return errors;
}

export function buildShiftLogsFromExtraction(params: {
  dateStr: string;
  timezone?: string | null;
  map: Map<string, ExtractedShiftFormField>;
}): ShiftLogPayload[] {
  const timezone = resolveShiftFormTimezone(params.timezone);
  const logs: ShiftLogPayload[] = [];

  const appendIntervals = (
    entries: IntervalEntry[],
    startStatus: string,
    endStatus: string,
  ) => {
    for (const entry of entries) {
      const startedAt = parseTimeOnDate(
        params.dateStr,
        entry.startTime,
        timezone,
      );
      const endedAt = parseTimeOnDate(
        params.dateStr,
        entry.endTime,
        timezone,
      );
      if (!startedAt || !endedAt) continue;
      logs.push({
        status: startStatus,
        timestamp: startedAt.toISOString(),
        latitude: 0,
        longitude: 0,
        ipAddress: '',
      });
      logs.push({
        status: endStatus,
        timestamp: endedAt.toISOString(),
        latitude: 0,
        longitude: 0,
        ipAddress: '',
      });
    }
  };

  appendIntervals(
    readIntervalEntries(params.map, 'lunch'),
    'LUNCH_START',
    'LUNCH_END',
  );
  appendIntervals(
    readIntervalEntries(params.map, 'break'),
    'BREAK_START',
    'BREAK_END',
  );

  return logs.sort(
    (a, b) =>
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}

export function coerceBoolean(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return ['true', 'yes', 'y', '1', 'checked', 'x'].includes(normalized);
  }
  return false;
}

export function parseTimeOnDate(
  dateStr: string,
  timeRaw: unknown,
  timezone?: string | null,
): Date | null {
  if (!dateStr || timeRaw == null) return null;
  const timeStr = String(timeRaw).trim();
  if (!timeStr) return null;

  const tz = timezone?.trim() || 'UTC';
  const formats = [
    'YYYY-MM-DD HH:mm',
    'YYYY-MM-DD H:mm',
    'YYYY-MM-DD h:mm A',
    'YYYY-MM-DD h:mm a',
    'YYYY-MM-DD HH:mm:ss',
  ];

  for (const format of formats) {
    const parsed = moment.tz(`${dateStr} ${timeStr}`, format, true, tz);
    if (parsed.isValid()) {
      return parsed.toDate();
    }
  }

  const fallback = moment.tz(`${dateStr} ${timeStr}`, tz);
  return fallback.isValid() ? fallback.toDate() : null;
}

function checklistStatus(
  field: ExtractedShiftFormField | undefined,
): 'PENDING' | 'COMPLETED' | 'SKIPPED' {
  if (!field || field.state === 'blank' || field.state === 'not_present') {
    return 'PENDING';
  }
  if (field.state !== 'observed') {
    return 'PENDING';
  }
  const values = field.values ?? {};
  if (values.completed === false) {
    return 'SKIPPED';
  }
  if (values.completed === true || coerceBoolean(values.completed)) {
    return 'COMPLETED';
  }
  if (field.value === false) {
    return 'SKIPPED';
  }
  if (coerceBoolean(field.value)) {
    return 'COMPLETED';
  }
  return 'PENDING';
}

function checklistComment(field: ExtractedShiftFormField | undefined): string {
  if (!field?.values || typeof field.values.comment !== 'string') {
    return '';
  }
  return field.values.comment.trim();
}

export function mapShiftFormExtractionToVisit(params: {
  dspId: string;
  clientId: string;
  orgName: string;
  extraction: ShiftFormExtractionResponse;
  carePlanLabels: unknown;
  timezone?: string | null;
  serviceType?: string | null;
  overrides?: Record<string, unknown>;
}): ShiftFormVisitMappingResult {
  const labels = normalizeCarePlanLabelsForDefinition(params.carePlanLabels);
  const actionableLabels = labels.filter((label) => label.actionable);
  const map = fieldMap(params.extraction.fields ?? []);
  const missingRequired: string[] = [];
  const reviewWarnings = [...(params.extraction.summary?.warnings ?? [])];

  const timezone = resolveShiftFormTimezone(params.timezone);
  const dateRaw = readScalar(map, 'date', params.overrides);
  const dateStr = normalizeDateString(dateRaw);
  if (!dateStr) {
    missingRequired.push('date');
  }

  const startedAt = dateStr
    ? parseTimeOnDate(
        dateStr,
        readScalar(map, 'start_time', params.overrides),
        timezone,
      )
    : null;
  const endedAt = dateStr
    ? parseTimeOnDate(
        dateStr,
        readScalar(map, 'end_time', params.overrides),
        timezone,
      )
    : null;
  if (!startedAt) missingRequired.push('start_time');
  if (!endedAt) missingRequired.push('end_time');

  const locationRaw = readScalar(map, 'location', params.overrides);
  const address =
    typeof locationRaw === 'string' && locationRaw.trim()
      ? locationRaw.trim()
      : '';
  if (!address) missingRequired.push('location');

  const notesRaw = readScalar(map, 'notes', params.overrides);
  const notes =
    typeof notesRaw === 'string' && notesRaw.trim() ? notesRaw.trim() : '';
  if (!notes) missingRequired.push('notes');

  const attestation = coerceBoolean(
    readScalar(map, 'attestation', params.overrides),
  );
  const attestationNameRaw = readScalar(
    map,
    'attestation_name',
    params.overrides,
  );
  const attestationName =
    typeof attestationNameRaw === 'string' && attestationNameRaw.trim()
      ? attestationNameRaw.trim()
      : '';
  if (!attestation) missingRequired.push('attestation');
  if (!attestationName) missingRequired.push('attestation_name');

  const visitId = randomUUID();
  const snapshotId = randomUUID();
  const nowIso = new Date().toISOString();
  const completedAtIso = (endedAt ?? new Date()).toISOString();

  const items: BulkUpsertItemDto[] = actionableLabels.map(
    (label: CarePlanLabelItem) => {
      const field = map.get(label.id);
      const status = checklistStatus(field);
      const comment = checklistComment(field);
      if (
        status === 'COMPLETED' &&
        (label.commentRequired ?? false) &&
        !comment
      ) {
        reviewWarnings.push(
          `Checklist item "${label.label}" is marked complete but has no comment.`,
        );
      }

      return {
        id: randomUUID(),
        snapshotId,
        visitId,
        clientId: params.clientId,
        sourceLabelKey: label.id,
        label: label.label,
        frequencyKind: label.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT,
        intervalHours: label.intervalHours ?? undefined,
        timesPerDay: label.timesPerDay ?? undefined,
        intervalDays: label.intervalDays ?? undefined,
        dayOfWeek: label.dayOfWeek ?? undefined,
        commentRequired: label.commentRequired ?? false,
        timeRequired: label.timeRequired ?? false,
        commentHelpText: label.commentHelpText ?? null,
        timeHelpText: label.timeHelpText ?? null,
        category: label.category ?? 'CHECKLIST',
        categoryColor: label.categoryColor ?? null,
        status,
        completedAt: status === 'COMPLETED' ? completedAtIso : undefined,
        completedByUserId: status === 'COMPLETED' ? params.dspId : undefined,
        comment: comment || undefined,
        clientUpdatedAt: nowIso,
      };
    },
  );

  const shiftLogs =
    dateStr != null
      ? buildShiftLogsFromExtraction({ dateStr, timezone, map })
      : [];

  const visitData = {
    id: params.dspId,
    dspId: params.dspId,
    clientId: params.clientId,
    orgName: params.orgName,
    status: SHIFT_STATUS.COMPLETED,
    draft: false,
    isManualTimeEntry: true,
    serviceType: params.serviceType?.trim() || 'PCA',
    startedAt: startedAt ?? new Date(0),
    endedAt: endedAt ?? new Date(0),
    submittedAt: new Date(),
    scheduledStartAt: startedAt?.toISOString(),
    scheduledEndAt: endedAt?.toISOString(),
    dateOfService: dateStr ?? undefined,
    address,
    notes,
    attestation,
    attestationName,
    followUp: false,
    clientPresent: false,
    medicationReviewed: false,
    safetyCheck: false,
    shiftLogs: JSON.stringify(shiftLogs),
  } as CreateVisitDto;

  return {
    visitData,
    snapshot: {
      id: snapshotId,
      visitId,
      clientId: params.clientId,
      sourceCarePlanLabelsHash: hashCarePlanLabels(labels),
      sourceCarePlanVersion: undefined,
      items,
    },
    missingRequired,
    reviewWarnings,
  };
}

export function isChecklistFieldKey(key: string): boolean {
  return !STANDARD_SCALAR_KEYS.has(key);
}
