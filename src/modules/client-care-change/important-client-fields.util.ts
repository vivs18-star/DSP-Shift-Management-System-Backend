import type { ClientCareChangeFieldDiff } from './entities/client-care-change-event.entity';
import {
  buildCarePlanStructuredDiff,
  carePlanLabelsMateriallyChanged,
} from './care-plan-diff.util';

/** Client fields that require DSP acknowledgement when changed. */
export const IMPORTANT_CLIENT_CHANGE_FIELDS = [
  'carePlanLabels',
  'carePlanCustomOptions',
  'medicationSupportRequired',
  'primaryContactName',
  'primaryContactPhone',
  'notes',
  'evvException',
  'allowTwoToOneCare',
  'allowThreeToOneCare',
  'safeZones',
] as const;

export type ImportantClientChangeField =
  (typeof IMPORTANT_CLIENT_CHANGE_FIELDS)[number];

export function filterImportantChangedFields(
  changedFields: Record<string, { oldValue: unknown; newValue: unknown }>,
): ClientCareChangeFieldDiff {
  const result: ClientCareChangeFieldDiff = {};
  for (const field of IMPORTANT_CLIENT_CHANGE_FIELDS) {
    const entry = changedFields[field];
    if (!entry) continue;

    if (field === 'carePlanLabels') {
      if (!carePlanLabelsMateriallyChanged(entry.oldValue, entry.newValue)) {
        continue;
      }
    }

    result[field] = entry;
  }
  return result;
}

export function hasImportantClientChanges(
  changedFields: Record<string, { oldValue: unknown; newValue: unknown }>,
): boolean {
  return Object.keys(filterImportantChangedFields(changedFields)).length > 0;
}

export function buildCarePlanDiffFromChangeFields(
  changeFields: ClientCareChangeFieldDiff,
) {
  const carePlanChange = changeFields.carePlanLabels;
  if (!carePlanChange) return null;
  return buildCarePlanStructuredDiff(
    carePlanChange.oldValue,
    carePlanChange.newValue,
  );
}
