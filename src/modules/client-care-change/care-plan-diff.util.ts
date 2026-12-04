import type { CarePlanLabelItem } from '@modules/patient/entities/patient.entity';
import {
  hashCarePlanLabels,
  normalizeCarePlanLabelsForDefinition,
} from '@modules/patient/shift-form-definition.builder';
import type { CarePlanStructuredDiff } from './entities/client-care-change-event.entity';

const CARE_PLAN_COMPARE_KEYS = [
  'label',
  'actionable',
  'frequencyKind',
  'intervalHours',
  'timesPerDay',
  'intervalDays',
  'dayOfWeek',
  'commentRequired',
  'timeRequired',
  'category',
  'documentLink',
] as const;

function normalizeForCompare(
  raw: unknown,
): CarePlanLabelItem[] {
  return normalizeCarePlanLabelsForDefinition(raw);
}

function pickCompareFields(
  item: CarePlanLabelItem,
): Record<string, unknown> {
  const out: Record<string, unknown> = { id: item.id };
  for (const key of CARE_PLAN_COMPARE_KEYS) {
    out[key] = item[key] ?? null;
  }
  return out;
}

function fieldDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { oldValue: unknown; newValue: unknown }> | null {
  const changes: Record<string, { oldValue: unknown; newValue: unknown }> = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (key === 'id') continue;
    const oldValue = before[key];
    const newValue = after[key];
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      changes[key] = { oldValue, newValue };
    }
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

export function buildCarePlanStructuredDiff(
  oldRaw: unknown,
  newRaw: unknown,
): CarePlanStructuredDiff | null {
  const before = normalizeForCompare(oldRaw);
  const after = normalizeForCompare(newRaw);

  const beforeById = new Map(before.map((item) => [item.id, item]));
  const afterById = new Map(after.map((item) => [item.id, item]));

  const added: Array<Record<string, unknown>> = [];
  const removed: Array<Record<string, unknown>> = [];
  const modified: CarePlanStructuredDiff['modified'] = [];

  for (const item of after) {
    if (!beforeById.has(item.id)) {
      added.push(pickCompareFields(item));
    }
  }

  for (const item of before) {
    if (!afterById.has(item.id)) {
      removed.push(pickCompareFields(item));
    }
  }

  for (const item of after) {
    const prior = beforeById.get(item.id);
    if (!prior) continue;
    const diff = fieldDiff(pickCompareFields(prior), pickCompareFields(item));
    if (diff) {
      modified.push({
        id: item.id,
        label: item.label,
        changes: diff,
      });
    }
  }

  if (added.length === 0 && removed.length === 0 && modified.length === 0) {
    return null;
  }

  return { added, removed, modified };
}

export function carePlanLabelsMateriallyChanged(
  oldRaw: unknown,
  newRaw: unknown,
): boolean {
  const diff = buildCarePlanStructuredDiff(oldRaw, newRaw);
  return diff !== null;
}

export function hashCarePlanLabelsFromRaw(raw: unknown): string {
  return hashCarePlanLabels(normalizeForCompare(raw));
}
