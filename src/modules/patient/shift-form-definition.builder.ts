import { createHash } from 'crypto';
import {
  CarePlanFrequencyKind,
  CarePlanLabelItem,
} from './entities/patient.entity';
import { applyLegacyCarePlanTiming } from './care-plan-timing.util';
import type {
  ShiftFormDefinition,
  ShiftFormFieldSpec,
} from '@modules/ai-assist/shift-summary.types';

const STANDARD_SHIFT_FIELDS: ShiftFormFieldSpec[] = [
  {
    key: 'date',
    label: 'Effective Date / Date of Form',
    section: 'timing',
    value_type: 'date',
    required: true,
  },
  {
    key: 'start_time',
    label: 'Start Time',
    section: 'timing',
    value_type: 'time',
    required: true,
  },
  {
    key: 'end_time',
    label: 'End Time',
    section: 'timing',
    value_type: 'time',
    required: true,
  },
  {
    key: 'total_hours',
    label: 'Total Hours Worked',
    section: 'timing',
    value_type: 'string',
    required: false,
  },
  {
    key: 'lunch',
    label: 'Lunch',
    section: 'timing',
    value_type: 'string',
    required: false,
  },
  {
    key: 'break',
    label: 'Break',
    section: 'timing',
    value_type: 'string',
    required: false,
  },
  {
    key: 'location',
    label: 'Location / Address',
    section: 'location',
    value_type: 'string',
    required: true,
  },
  {
    key: 'notes',
    label: 'Shift Notes',
    section: 'notes',
    value_type: 'string',
    required: true,
  },
  {
    key: 'attestation',
    label: 'Acknowledgment certified',
    section: 'acknowledgment',
    value_type: 'boolean',
    required: true,
  },
  {
    key: 'attestation_name',
    label: 'Printed Name',
    section: 'acknowledgment',
    value_type: 'string',
    required: true,
  },
  {
    key: 'signature_present',
    label: 'Signature',
    section: 'acknowledgment',
    value_type: 'boolean',
    required: false,
  },
  {
    key: 'date_signed',
    label: 'Date Signed',
    section: 'acknowledgment',
    value_type: 'date',
    required: false,
  },
];

export function normalizeCarePlanLabelsForDefinition(
  raw: unknown,
): CarePlanLabelItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is CarePlanLabelItem =>
        item != null &&
        typeof item === 'object' &&
        'label' in item &&
        Boolean((item as CarePlanLabelItem).label),
    )
    .map((raw) => {
      // Derive structured timing from the legacy free-text `frequency` key.
      const item = applyLegacyCarePlanTiming(raw);
      return {
        ...item,
        actionable: item.actionable ?? false,
        category: item.category ?? 'CHECKLIST',
        frequencyKind:
          item.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT,
        commentRequired: item.commentRequired ?? item.noteRequired ?? false,
        timeRequired: item.timeRequired ?? false,
      };
    });
}

export function hashCarePlanLabels(labels: CarePlanLabelItem[]): string {
  const payload = labels.map((label) => ({
    id: label.id,
    label: label.label,
    actionable: label.actionable ?? false,
    category: label.category ?? 'CHECKLIST',
    frequencyKind: label.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT,
    intervalHours: label.intervalHours ?? null,
    timesPerDay: label.timesPerDay ?? null,
    // Added only when set so hashes of existing care plans stay stable.
    ...(label.intervalDays != null ? { intervalDays: label.intervalDays } : {}),
    ...(label.dayOfWeek != null ? { dayOfWeek: label.dayOfWeek } : {}),
    commentRequired: label.commentRequired ?? false,
    timeRequired: label.timeRequired ?? false,
  }));
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function checklistFieldFromLabel(label: CarePlanLabelItem): ShiftFormFieldSpec {
  return {
    key: label.id,
    label: label.label,
    section: 'checklist',
    value_type: 'checklist_item',
    required: false,
    comment_required: label.commentRequired ?? false,
    time_required: label.timeRequired ?? false,
  };
}

/**
 * Build the AI extraction template from the same client care-plan config used
 * for shift-form PDF generation and the DSP New Shift checklist snapshot.
 */
export function buildShiftFormDefinition(params: {
  dspId: string;
  clientId: string;
  carePlanLabels: unknown;
  timezone?: string | null;
}): ShiftFormDefinition {
  const labels = normalizeCarePlanLabelsForDefinition(params.carePlanLabels);
  const checklistFields = labels
    .filter((label) => label.actionable)
    .map(checklistFieldFromLabel);

  return {
    schema_version: '2.0',
    dsp_id: params.dspId,
    client_id: params.clientId,
    timezone: params.timezone?.trim() || undefined,
    definition_hash: hashCarePlanLabels(labels),
    fields: [...STANDARD_SHIFT_FIELDS, ...checklistFields],
  };
}
