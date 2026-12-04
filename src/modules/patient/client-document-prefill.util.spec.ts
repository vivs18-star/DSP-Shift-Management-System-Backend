import {
  CLIENT_PREFILL_FIELDS,
  buildClientPrefillSystemPrompt,
  normalizeClientPrefill,
  normalizePhone,
  parseModelJson,
} from './client-document-prefill.util';

describe('client document prefill utils', () => {
  describe('parseModelJson', () => {
    it('parses plain JSON', () => {
      expect(parseModelJson('{"fields":{}}')).toEqual({ fields: {} });
    });

    it('parses JSON wrapped in code fences and prose', () => {
      expect(
        parseModelJson('```json\n{"fields":{"firstName":"Ann"}}\n```'),
      ).toEqual({ fields: { firstName: 'Ann' } });
      expect(parseModelJson('Here you go: {"a":1} thanks')).toEqual({ a: 1 });
    });

    it('returns null for non-object replies', () => {
      expect(parseModelJson('not json')).toBeNull();
      expect(parseModelJson('[1,2]')).toBeNull();
    });
  });

  describe('normalizePhone', () => {
    it('formats US numbers like CreatePatientDto expects', () => {
      expect(normalizePhone('(503) 555-1234')).toBe('+1 503-555-1234');
      expect(normalizePhone('1-503-555-1234')).toBe('+1 503-555-1234');
      expect(normalizePhone('+44 503 555 1234')).toBe('+44 503-555-1234');
    });

    it('returns null for unrecognizable numbers', () => {
      expect(normalizePhone('555-12')).toBeNull();
    });
  });

  describe('normalizeClientPrefill', () => {
    it('returns every field with found flags and confidence', () => {
      const result = normalizeClientPrefill({
        fields: {
          firstName: { value: ' Jane ', confidence: 0.95 },
          lastName: { value: 'Doe', confidence: 90 },
          phone: { value: '503.555.1234', confidence: 0.8 },
          address: { value: '123 Main St, Portland, OR 97201' },
          county: { value: 'N/A', confidence: 0.9 },
          monthlyHoursAllocation: { value: '120 hours', confidence: 0.7 },
          school: null,
        },
      });

      expect(Object.keys(result.fields).sort()).toEqual(
        CLIENT_PREFILL_FIELDS.map((f) => f.key).sort(),
      );
      expect(result.fields.firstName).toEqual({
        value: 'Jane',
        found: true,
        confidence: 0.95,
      });
      expect(result.fields.lastName.confidence).toBe(0.9);
      expect(result.fields.phone.value).toBe('+1 503-555-1234');
      expect(result.fields.address).toEqual({
        value: '123 Main St, Portland, OR 97201',
        found: true,
        confidence: 0.5,
      });
      expect(result.fields.county).toEqual({
        value: null,
        found: false,
        confidence: 0,
      });
      expect(result.fields.monthlyHoursAllocation.value).toBe(120);
      expect(result.missingFields).toEqual(
        expect.arrayContaining(['county', 'school', 'notes']),
      );
      expect(result.missingFields).not.toContain('firstName');
    });

    it('accepts flat field maps and keeps unparseable phones with low confidence', () => {
      const result = normalizeClientPrefill({
        firstName: 'Sam',
        primaryContactPhone: 'ext 12',
      });
      expect(result.fields.firstName.found).toBe(true);
      expect(result.fields.primaryContactPhone).toEqual({
        value: 'ext 12',
        found: true,
        confidence: 0.3,
      });
    });

    it('marks everything missing for empty input', () => {
      const result = normalizeClientPrefill(null);
      expect(result.missingFields).toHaveLength(CLIENT_PREFILL_FIELDS.length);
    });

    it('truncates values to the column length', () => {
      const result = normalizeClientPrefill({
        fields: { county: { value: 'x'.repeat(300), confidence: 1 } },
      });
      expect(String(result.fields.county.value)).toHaveLength(100);
    });
  });

  it('lists every field in the system prompt', () => {
    const prompt = buildClientPrefillSystemPrompt();
    for (const field of CLIENT_PREFILL_FIELDS) {
      expect(prompt).toContain(field.key);
    }
  });
});
