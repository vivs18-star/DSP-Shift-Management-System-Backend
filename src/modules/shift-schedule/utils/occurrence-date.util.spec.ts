import { normalizeOccurrenceDate } from './occurrence-date.util';

describe('normalizeOccurrenceDate', () => {
  it('returns ISO date strings unchanged', () => {
    expect(normalizeOccurrenceDate('2026-07-07')).toBe('2026-07-07');
  });

  it('extracts date portion from ISO timestamps', () => {
    expect(normalizeOccurrenceDate('2026-07-07T00:00:00.000Z')).toBe(
      '2026-07-07',
    );
  });

  it('normalizes Date instances using local calendar day', () => {
    expect(normalizeOccurrenceDate(new Date(2026, 6, 7, 15, 30, 0))).toBe(
      '2026-07-07',
    );
  });

  it('returns null for empty values', () => {
    expect(normalizeOccurrenceDate(null)).toBeNull();
    expect(normalizeOccurrenceDate(undefined)).toBeNull();
  });
});
