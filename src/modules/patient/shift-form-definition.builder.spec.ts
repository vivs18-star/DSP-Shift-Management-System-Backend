import { CarePlanFrequencyKind } from './entities/patient.entity';
import {
  buildShiftFormDefinition,
  hashCarePlanLabels,
  normalizeCarePlanLabelsForDefinition,
} from './shift-form-definition.builder';

describe('shift-form-definition.builder', () => {
  const carePlanLabels = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      label: 'Hydration support',
      actionable: true,
      category: 'CHECKLIST',
      commentRequired: true,
      timeRequired: false,
      frequencyKind: CarePlanFrequencyKind.DAILY,
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      label: 'Legacy note-only item',
      actionable: false,
      category: 'OTHER',
    },
  ];

  it('includes standard shift fields plus actionable checklist items', () => {
    const definition = buildShiftFormDefinition({
      dspId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      clientId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      carePlanLabels,
      timezone: 'America/New_York',
    });

    expect(definition.schema_version).toBe('2.0');
    expect(definition.dsp_id).toBe('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
    expect(definition.client_id).toBe('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    expect(definition.timezone).toBe('America/New_York');
    expect(definition.fields.map((field) => field.key)).toEqual([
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
      '11111111-1111-1111-1111-111111111111',
    ]);
    expect(
      definition.fields.find(
        (field) => field.key === '11111111-1111-1111-1111-111111111111',
      ),
    ).toMatchObject({
      value_type: 'checklist_item',
      section: 'checklist',
      comment_required: true,
      time_required: false,
    });
  });

  it('normalizes legacy care plan rows and hashes deterministically', () => {
    const normalized = normalizeCarePlanLabelsForDefinition(carePlanLabels);
    expect(normalized[0].actionable).toBe(true);
    expect(normalized[1].actionable).toBe(false);
    expect(hashCarePlanLabels(normalized)).toHaveLength(64);
  });
});
