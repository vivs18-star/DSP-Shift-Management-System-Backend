import { findKeywordMatches } from './incident-keyword-scan.util';

describe('findKeywordMatches', () => {
  it('returns a match with an excerpt when a keyword appears (case-insensitive)', () => {
    const matches = findKeywordMatches(
      ['fall'],
      [
        {
          source: 'Shift Notes',
          text: 'Client had a bad FALL near the stairs today.',
        },
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0].keyword).toBe('fall');
    expect(matches[0].source).toBe('Shift Notes');
    expect(matches[0].excerpt.toLowerCase()).toContain('fall');
  });

  it('returns no matches for clean notes', () => {
    const matches = findKeywordMatches(
      ['fall', 'bruise'],
      [
        {
          source: 'Shift Notes',
          text: 'Client had a great day, all activities completed.',
        },
      ],
    );

    expect(matches).toHaveLength(0);
  });

  it('ignores null/undefined/empty text sources', () => {
    const matches = findKeywordMatches(
      ['fall'],
      [
        { source: 'Notes', text: null },
        { source: 'Summary', text: undefined },
        { source: 'Comment', text: '' },
      ],
    );

    expect(matches).toHaveLength(0);
  });

  it('matches across multiple sources and multiple keywords', () => {
    const matches = findKeywordMatches(
      ['fall', 'police'],
      [
        { source: 'Shift Notes', text: 'Client seemed fine.' },
        {
          source: 'Checklist: Safety Check',
          text: 'Had to call the police after a fall.',
        },
      ],
    );

    expect(matches).toHaveLength(2);
    expect(matches.map((m) => m.keyword).sort()).toEqual(['fall', 'police']);
    expect(matches.every((m) => m.source === 'Checklist: Safety Check')).toBe(
      true,
    );
  });

  it('trims and de-duplicates blank/duplicate configured keywords', () => {
    const matches = findKeywordMatches(
      ['fall', 'fall', '  ', ''],
      [{ source: 'Shift Notes', text: 'Client had a fall today.' }],
    );

    expect(matches).toHaveLength(1);
  });

  it('returns no matches when no keywords are configured', () => {
    const matches = findKeywordMatches(
      [],
      [{ source: 'Shift Notes', text: 'Client had a fall today.' }],
    );

    expect(matches).toHaveLength(0);
  });
});
