import { CarePlanFrequencyKind } from './entities/patient.entity';
import {
  buildShiftLogsFromExtraction,
  coerceBoolean,
  mapShiftFormExtractionToVisit,
  normalizeDateString,
  parseTimeOnDate,
  validatePauseIntervalsWithinShift,
} from './shift-form-visit.mapper';

describe('shift-form-visit.mapper', () => {
  const carePlanLabels = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      label: 'Hydration support',
      actionable: true,
      category: 'CHECKLIST',
      commentRequired: true,
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
    },
  ];

  const baseExtraction = {
    schema_version: '2.0' as const,
    dsp_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    client_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    summary: {
      page_count: 1,
      definition_hash: 'abc',
      review_required: false,
      warnings: [],
    },
    fields: [
      {
        key: 'date',
        value: '2026-09-08',
        values: null,
        state: 'observed' as const,
        confidence: 0.95,
        source: 'handwritten',
      },
      {
        key: 'start_time',
        value: '09:00',
        values: null,
        state: 'observed' as const,
        confidence: 0.9,
        source: 'handwritten',
      },
      {
        key: 'end_time',
        value: '11:30',
        values: null,
        state: 'observed' as const,
        confidence: 0.9,
        source: 'handwritten',
      },
      {
        key: 'location',
        value: '123 Main St',
        values: null,
        state: 'observed' as const,
        confidence: 0.88,
        source: 'handwritten',
      },
      {
        key: 'notes',
        value: 'Shift completed without incident.',
        values: null,
        state: 'observed' as const,
        confidence: 0.92,
        source: 'handwritten',
      },
      {
        key: 'attestation',
        value: true,
        values: null,
        state: 'observed' as const,
        confidence: 0.99,
        source: 'printed',
      },
      {
        key: 'attestation_name',
        value: 'Jane DSP',
        values: null,
        state: 'observed' as const,
        confidence: 0.99,
        source: 'handwritten',
      },
      {
        key: '11111111-1111-1111-1111-111111111111',
        value: null,
        values: { completed: true, comment: 'Drank 16 oz water.' },
        state: 'observed' as const,
        confidence: 0.91,
        source: 'handwritten',
      },
    ],
  };

  it('maps scalar fields and checklist items into visit + snapshot payloads', () => {
    const mapped = mapShiftFormExtractionToVisit({
      dspId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      clientId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      orgName: 'Default Organization',
      extraction: baseExtraction,
      carePlanLabels,
      timezone: 'America/New_York',
    });

    expect(mapped.missingRequired).toEqual([]);
    expect(mapped.visitData.address).toBe('123 Main St');
    expect(mapped.visitData.isManualTimeEntry).toBe(true);
    expect(mapped.visitData.attestationName).toBe('Jane DSP');
    expect(mapped.snapshot.items).toHaveLength(1);
    expect(mapped.snapshot.items[0].status).toBe('COMPLETED');
    expect(mapped.snapshot.items[0].comment).toBe('Drank 16 oz water.');
  });

  it('reports missing required scalar fields', () => {
    const mapped = mapShiftFormExtractionToVisit({
      dspId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      clientId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      orgName: 'Default Organization',
      extraction: {
        ...baseExtraction,
        fields: baseExtraction.fields.filter((field) => field.key !== 'notes'),
      },
      carePlanLabels,
    });

    expect(mapped.missingRequired).toContain('notes');
  });

  it('coerces common attestation boolean strings', () => {
    expect(coerceBoolean('yes')).toBe(true);
    expect(coerceBoolean('checked')).toBe(true);
    expect(coerceBoolean('no')).toBe(false);
  });

  it('parses 12-hour times in a timezone', () => {
    const parsed = parseTimeOnDate(
      '2026-09-08',
      '9:30 AM',
      'America/New_York',
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.toISOString()).toContain('2026-09-08');
  });

  it('normalizes US-style dates before parsing shift times', () => {
    expect(normalizeDateString('09/11/2026')).toBe('2026-09-11');
    const mapped = mapShiftFormExtractionToVisit({
      dspId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      clientId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      orgName: 'Default Organization',
      extraction: {
        ...baseExtraction,
        fields: baseExtraction.fields.map((field) =>
          field.key === 'date' ? { ...field, value: '09/11/2026' } : field,
        ),
      },
      carePlanLabels,
      timezone: 'Asia/Kolkata',
    });
    expect(mapped.missingRequired).toEqual([]);
    expect(mapped.visitData.startedAt?.toISOString()).toBe(
      '2026-09-11T03:30:00.000Z',
    );
  });

  it('maps lunch and break interval entries into shift logs', () => {
    const mapped = mapShiftFormExtractionToVisit({
      dspId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      clientId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      orgName: 'Default Organization',
      extraction: {
        ...baseExtraction,
        fields: [
          ...baseExtraction.fields,
          {
            key: 'lunch',
            value: '2 hours',
            values: {
              entries: [{ startTime: '12:00', endTime: '13:00' }],
            },
            state: 'observed' as const,
            confidence: 1,
            source: 'manual',
          },
          {
            key: 'break',
            value: '15 minutes',
            values: {
              entries: [{ startTime: '15:00', endTime: '15:15' }],
            },
            state: 'observed' as const,
            confidence: 1,
            source: 'manual',
          },
        ],
      },
      carePlanLabels,
      timezone: 'America/New_York',
    });

    const logs = JSON.parse(String(mapped.visitData.shiftLogs)) as Array<{
      status: string;
    }>;
    expect(logs.map((log) => log.status)).toEqual([
      'LUNCH_START',
      'LUNCH_END',
      'BREAK_START',
      'BREAK_END',
    ]);
  });

  it('rejects lunch/break intervals outside shift bounds', () => {
    const map = new Map(
      [
        {
          key: 'lunch',
          value: '1 hour',
          values: {
            entries: [{ startTime: '12:00', endTime: '13:00' }],
          },
          state: 'observed' as const,
          confidence: 1,
          source: 'manual',
        },
      ].map((field) => [field.key, field]),
    );
    const startedAt = parseTimeOnDate(
      '2026-09-08',
      '09:00',
      'America/New_York',
    );
    const endedAt = parseTimeOnDate(
      '2026-09-08',
      '11:30',
      'America/New_York',
    );
    expect(startedAt).not.toBeNull();
    expect(endedAt).not.toBeNull();

    const errors = validatePauseIntervalsWithinShift({
      dateStr: '2026-09-08',
      timezone: 'America/New_York',
      startedAt: startedAt as Date,
      endedAt: endedAt as Date,
      map,
    });
    expect(errors.lunch).toContain('within the shift start and end times');
  });

  it('accepts lunch/break intervals within shift bounds', () => {
    const map = new Map(
      [
        {
          key: 'lunch',
          value: '30 minutes',
          values: {
            entries: [{ startTime: '10:00', endTime: '10:30' }],
          },
          state: 'observed' as const,
          confidence: 1,
          source: 'manual',
        },
      ].map((field) => [field.key, field]),
    );
    const startedAt = parseTimeOnDate(
      '2026-09-08',
      '09:00',
      'America/New_York',
    );
    const endedAt = parseTimeOnDate(
      '2026-09-08',
      '11:30',
      'America/New_York',
    );

    const errors = validatePauseIntervalsWithinShift({
      dateStr: '2026-09-08',
      timezone: 'America/New_York',
      startedAt: startedAt as Date,
      endedAt: endedAt as Date,
      map,
    });
    expect(errors.lunch).toBeUndefined();
  });

  it('builds ordered shift logs from extraction map', () => {
    const map = new Map(
      [
        {
          key: 'lunch',
          value: null,
          values: {
            entries: [{ startTime: '12:30', endTime: '13:00' }],
          },
          state: 'observed' as const,
          confidence: 1,
          source: 'manual',
        },
      ].map((field) => [field.key, field]),
    );
    const logs = buildShiftLogsFromExtraction({
      dateStr: '2026-09-11',
      timezone: 'Asia/Kolkata',
      map,
    });
    expect(logs).toHaveLength(2);
    expect(logs[0]?.status).toBe('LUNCH_START');
    expect(logs[1]?.status).toBe('LUNCH_END');
  });
});
