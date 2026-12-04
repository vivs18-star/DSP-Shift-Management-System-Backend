import {
  addressesLikelySame,
  collectDspCountyNames,
  countiesMatch,
  distanceWithinRange,
  dspServiceAreaSelections,
  normalizeAddressForComparison,
  normalizeCountyName,
  parseMileRangeLabel,
  serviceAreaMatches,
} from './dsp-match.distance';

describe('dsp-match.distance', () => {
  describe('normalizeCountyName', () => {
    it('strips County suffix and lowercases', () => {
      expect(normalizeCountyName('Multnomah County')).toBe('multnomah');
      expect(normalizeCountyName('  WASHINGTON  ')).toBe('washington');
    });
  });

  describe('parseMileRangeLabel', () => {
    it('parses seeded range labels', () => {
      expect(parseMileRangeLabel('1-5')).toEqual({ kind: 'max', maxMiles: 5 });
      expect(parseMileRangeLabel('6-10')).toEqual({
        kind: 'max',
        maxMiles: 10,
      });
      expect(parseMileRangeLabel('11-15')).toEqual({
        kind: 'max',
        maxMiles: 15,
      });
      expect(parseMileRangeLabel('Greater than 15')).toEqual({
        kind: 'unlimited',
      });
      expect(parseMileRangeLabel('Greater Than 15')).toEqual({
        kind: 'unlimited',
      });
      expect(parseMileRangeLabel('Depends')).toEqual({ kind: 'depends' });
    });
  });

  describe('distanceWithinRange', () => {
    it('matches within max miles', () => {
      expect(distanceWithinRange(3, '1-5')).toBe(true);
      expect(distanceWithinRange(5, '1-5')).toBe(true);
      expect(distanceWithinRange(5.1, '1-5')).toBe(false);
      expect(distanceWithinRange(8, '6-10')).toBe(true);
      expect(distanceWithinRange(12, '6-10')).toBe(false);
    });

    it('accepts 0 mi (same address) and float noise at the boundary', () => {
      expect(distanceWithinRange(0, '1-5')).toBe(true);
      expect(distanceWithinRange(0, '6-10')).toBe(true);
      expect(distanceWithinRange(5 + 1e-9, '1-5')).toBe(true);
    });

    it('treats greater-than-15 and depends as matching', () => {
      expect(distanceWithinRange(1, 'Greater than 15')).toBe(true);
      expect(distanceWithinRange(40, 'Greater Than 15')).toBe(true);
      expect(distanceWithinRange(9, 'Depends')).toBe(true);
    });
  });

  describe('countiesMatch / collectDspCountyNames', () => {
    it('matches against stateCounties and legacy county CSV', () => {
      const names = collectDspCountyNames({
        county: 'Clark, Multnomah',
        stateCounties: [{ state: 'OR', counties: ['Washington'] }],
      });
      expect(countiesMatch('Multnomah County', names)).toBe(true);
      expect(countiesMatch('Washington', names)).toBe(true);
      expect(countiesMatch('Lane', names)).toBe(false);
    });
  });

  describe('addressesLikelySame', () => {
    it('treats USPS abbreviations, state names and trailing country as equal', () => {
      expect(
        addressesLikelySame(
          '123 Test St, Galena, OH 43021, USA',
          '123 Test Street, Galena, Ohio 43021',
        ),
      ).toBe(true);
      expect(
        addressesLikelySame(
          '123 Test St, Galena, OH 43021, USA',
          '123 Test Street, Galena, Ohio, 43021',
        ),
      ).toBe(true);
    });

    it('matches street + ZIP when city text differs', () => {
      expect(
        addressesLikelySame(
          '123 Test St, Galena, OH 43021',
          '123 Test Street, Berkshire Township, OH 43021-1234',
        ),
      ).toBe(true);
    });

    it('does not match different streets, numbers or ZIPs', () => {
      expect(
        addressesLikelySame(
          '123 Test St, Galena, OH 43021',
          '124 Test St, Galena, OH 43021',
        ),
      ).toBe(false);
      expect(
        addressesLikelySame(
          '123 Test St, Galena, OH 43021',
          '123 Test St, Columbus, OH 43215',
        ),
      ).toBe(false);
      expect(addressesLikelySame('', '123 Test St')).toBe(false);
    });

    it('normalizes consistently', () => {
      expect(
        normalizeAddressForComparison('123 Test Street, Galena, Ohio 43021'),
      ).toBe('123 test st galena oh 43021');
    });
  });

  describe('dspServiceAreaSelections', () => {
    it('prefers State & County Selections', () => {
      expect(
        dspServiceAreaSelections({
          state: 'Oregon',
          county: 'Multnomah',
          stateCounties: [{ state: 'California', counties: ['Orange'] }],
        }),
      ).toEqual([{ state: 'California', counties: ['Orange'] }]);
    });

    it('falls back to legacy state/county columns', () => {
      expect(
        dspServiceAreaSelections({
          state: 'Ohio',
          county: 'Delaware County, Franklin',
          stateCounties: null,
        }),
      ).toEqual([
        { state: 'Ohio', counties: ['Delaware County', 'Franklin'] },
      ]);
      const empty = dspServiceAreaSelections({ state: null, county: null });
      expect(empty).toEqual([]);
    });
  });

  describe('serviceAreaMatches', () => {
    const californiaService = [
      { state: 'California', counties: ['Los Angeles', 'Orange'] },
    ];

    it('matches a California address to a DSP who only serves California', () => {
      expect(
        serviceAreaMatches(
          { state: 'CA', county: 'Los Angeles County' },
          californiaService,
        ),
      ).toBe(true);
    });

    it('does not match the DSP home state when it is not in selections', () => {
      expect(
        serviceAreaMatches(
          { state: 'Oregon', county: 'Multnomah' },
          californiaService,
        ),
      ).toBe(false);
    });

    it('matches on state alone when the search county is omitted', () => {
      expect(
        serviceAreaMatches(
          { state: 'California', county: null },
          californiaService,
        ),
      ).toBe(true);
    });

    it('rejects a county the DSP did not select in that state', () => {
      expect(
        serviceAreaMatches(
          { state: 'California', county: 'San Diego' },
          californiaService,
        ),
      ).toBe(false);
    });

    it('returns true when the search has no state or county', () => {
      expect(
        serviceAreaMatches({ state: null, county: null }, californiaService),
      ).toBe(true);
    });
  });
});
