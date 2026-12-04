import { BadRequestException } from '@nestjs/common';
import {
  CarePlanFrequencyKind,
  type CarePlanLabelItem,
} from './entities/patient.entity';
import { applyLegacyCarePlanTiming } from './care-plan-timing.util';

/**
 * Client Edit → checklist "Why was this change made?" support.
 *
 * The API diffs the incoming checklist against the stored one so the audit
 * record can be trusted, and requires a reason whenever anything changed.
 */

export const CHECKLIST_CHANGE_REASON_MAX_LENGTH = 1000;
export const CHECKLIST_CHANGE_REASON_REQUIRED_CODE =
  'CHECKLIST_CHANGE_REASON_REQUIRED';
export const CHECKLIST_CHANGE_REASON_TOO_LONG_CODE =
  'CHECKLIST_CHANGE_REASON_TOO_LONG';

/**
 * Where the changed value came from:
 * - `ai_suggestion`: item came from Generate Checklist (frontend hint)
 * - `previous_value`: item was already saved on the client
 * - `manual`: item added by hand
 */
export type ChecklistChangeSource =
  | 'ai_suggestion'
  | 'previous_value'
  | 'manual';
export type ChecklistChangeType = 'added' | 'removed' | 'modified';

export const CHECKLIST_TRACKED_FIELDS = [
  'label',
  'actionable',
  'frequencyKind',
  'intervalHours',
  'timesPerDay',
  'category',
  'categoryColor',
  'commentRequired',
  'timeRequired',
  'commentHelpText',
  'timeHelpText',
  'documentLink',
] as const;

export type ChecklistTrackedField = (typeof CHECKLIST_TRACKED_FIELDS)[number];

const FIELD_LABELS: Record<ChecklistTrackedField, string> = {
  label: 'text',
  actionable: 'actionable',
  frequencyKind: 'frequency',
  intervalHours: 'interval (hours)',
  timesPerDay: 'times per day',
  category: 'category',
  categoryColor: 'shade',
  commentRequired: 'require note on completion',
  timeRequired: 'require time on completion',
  commentHelpText: 'note help text',
  timeHelpText: 'time help text',
  documentLink: 'document link',
};

const FREQUENCY_LABELS: Record<string, string> = {
  [CarePlanFrequencyKind.ONCE_PER_SHIFT]: 'Once per shift',
  [CarePlanFrequencyKind.DAILY]: 'Daily',
  [CarePlanFrequencyKind.WEEKLY]: 'Weekly',
  [CarePlanFrequencyKind.EVERY_N_HOURS]: 'Every N hours',
  [CarePlanFrequencyKind.N_TIMES_PER_DAY]: 'N times per day',
};

export interface ChecklistFieldChange {
  field: ChecklistTrackedField;
  before: unknown;
  after: unknown;
}

export interface ChecklistItemChange {
  type: ChecklistChangeType;
  itemId: string;
  label: string;
  source: ChecklistChangeSource;
  /** Field-level before/after. For AI items, `before` is the AI suggestion. */
  fields: ChecklistFieldChange[];
  /** Human-readable line for the "Changes Made" list. */
  summary: string;
}

/** Optional per-item hint sent by the frontend. */
export interface ChecklistItemHint {
  source?: 'ai_suggestion' | 'previous_value';
  aiOriginal?: Partial<Record<ChecklistTrackedField, unknown>>;
}

type Snapshot = Record<ChecklistTrackedField, unknown>;

function emptyToNull(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return value ?? null;
}

function snapshot(rawItem: Partial<CarePlanLabelItem>): Snapshot {
  // Stored rows may only carry the legacy free-text timing; compare them in
  // the structured shape they are read (and saved) in.
  const item = applyLegacyCarePlanTiming(rawItem);
  const frequencyKind =
    item.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT;
  return {
    label: String(item.label ?? '').trim(),
    actionable: item.actionable ?? false,
    frequencyKind,
    // Same rule as the save path: these only count for their frequency kind.
    intervalHours:
      frequencyKind === CarePlanFrequencyKind.EVERY_N_HOURS
        ? (item.intervalHours ?? null)
        : null,
    timesPerDay:
      frequencyKind === CarePlanFrequencyKind.N_TIMES_PER_DAY
        ? (item.timesPerDay ?? null)
        : null,
    category: item.category ?? 'CHECKLIST',
    categoryColor: emptyToNull(item.categoryColor),
    commentRequired: item.commentRequired ?? item.noteRequired ?? false,
    timeRequired: item.timeRequired ?? false,
    commentHelpText: emptyToNull(item.commentHelpText),
    timeHelpText: emptyToNull(item.timeHelpText),
    documentLink: item.documentLink ?? null,
  };
}

/** JSON with sorted keys; jsonb does not keep key order. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  fields: readonly ChecklistTrackedField[] = CHECKLIST_TRACKED_FIELDS,
): ChecklistFieldChange[] {
  const changes: ChecklistFieldChange[] = [];
  for (const field of fields) {
    if (stableStringify(before[field]) !== stableStringify(after[field])) {
      changes.push({ field, before: before[field], after: after[field] });
    }
  }
  return changes;
}

function formatValue(field: ChecklistTrackedField, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (field === 'frequencyKind') {
    return FREQUENCY_LABELS[String(value)] ?? String(value);
  }
  if (field === 'documentLink') return 'linked';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field === 'label') return `"${String(value)}"`;
  if (typeof value === 'object') return stableStringify(value);
  return String(value as string | number);
}

function describeFields(fields: ChecklistFieldChange[]): string {
  return fields
    .map(
      (change) =>
        `${FIELD_LABELS[change.field]} ${formatValue(change.field, change.before)} → ${formatValue(change.field, change.after)}`,
    )
    .join('; ');
}

/**
 * Diffs the stored checklist against the one being saved. Items match by id.
 * Hints are keyed by item id (after normalization).
 */
export function buildChecklistChanges(
  beforeRaw: CarePlanLabelItem[] | null | undefined,
  afterRaw: CarePlanLabelItem[] | null | undefined,
  hints: Map<string, ChecklistItemHint> = new Map(),
): ChecklistItemChange[] {
  const before = Array.isArray(beforeRaw) ? beforeRaw : [];
  const after = Array.isArray(afterRaw) ? afterRaw : [];
  const keyOf = (item: CarePlanLabelItem, index: number, side: string) =>
    item?.id ? String(item.id) : `${side}-${index}`;

  const beforeById = new Map(
    before.map((item, index) => [keyOf(item, index, 'before'), item]),
  );
  const afterIds = new Set(
    after.map((item, index) => keyOf(item, index, 'after')),
  );

  const changes: ChecklistItemChange[] = [];

  after.forEach((item, index) => {
    const itemId = keyOf(item, index, 'after');
    const hint = hints.get(itemId);
    const next = snapshot(item);
    const label = String(next.label);
    const prior = beforeById.get(itemId);

    if (!prior) {
      const isAi =
        hint?.source === 'ai_suggestion' || Boolean(hint?.aiOriginal);
      let fields: ChecklistFieldChange[] = [];
      if (hint?.aiOriginal) {
        const original = hint.aiOriginal;
        const compared = CHECKLIST_TRACKED_FIELDS.filter(
          (field) => original[field] !== undefined,
        );
        fields = diffSnapshots(
          snapshot(original as Partial<CarePlanLabelItem>),
          next,
          compared,
        );
      }
      const base = `Added ${isAi ? 'AI suggestion ' : ''}"${label}"`;
      changes.push({
        type: 'added',
        itemId,
        label,
        source: isAi ? 'ai_suggestion' : 'manual',
        fields,
        summary: fields.length
          ? `${base} (edited from AI suggestion: ${describeFields(fields)})`
          : base,
      });
      return;
    }

    const fields = diffSnapshots(snapshot(prior), next);
    if (!fields.length) return;
    changes.push({
      type: 'modified',
      itemId,
      label,
      source:
        hint?.source === 'ai_suggestion' ? 'ai_suggestion' : 'previous_value',
      fields,
      summary: `Updated "${label}": ${describeFields(fields)}`,
    });
  });

  before.forEach((item, index) => {
    const itemId = keyOf(item, index, 'before');
    if (afterIds.has(itemId)) return;
    const label = String(snapshot(item).label);
    changes.push({
      type: 'removed',
      itemId,
      label,
      source: 'previous_value',
      fields: [],
      summary: `Removed "${label}"`,
    });
  });

  return changes;
}

export function normalizeChecklistChangeReason(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/**
 * Returns the trimmed reason when the save changes the checklist, `null` when
 * nothing changed. Throws 400 (with the change list, so the frontend can show
 * it in the popup) when changes exist but no reason was given.
 */
export function assertChecklistChangeReason(
  changes: ChecklistItemChange[],
  rawReason: unknown,
): string | null {
  if (changes.length === 0) return null;
  const reason = normalizeChecklistChangeReason(rawReason);
  if (!reason) {
    throw new BadRequestException({
      code: CHECKLIST_CHANGE_REASON_REQUIRED_CODE,
      message: 'Please enter why this checklist change was made.',
      changes,
    });
  }
  if (reason.length > CHECKLIST_CHANGE_REASON_MAX_LENGTH) {
    throw new BadRequestException({
      code: CHECKLIST_CHANGE_REASON_TOO_LONG_CODE,
      message: `Change reason must be ${CHECKLIST_CHANGE_REASON_MAX_LENGTH} characters or fewer.`,
    });
  }
  return reason;
}
