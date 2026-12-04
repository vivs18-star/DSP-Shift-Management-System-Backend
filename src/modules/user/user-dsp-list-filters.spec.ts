import {
  applyUserDspListFilters,
  normalizeAvailableWeekdays,
  normalizeCountyName,
  resolveAvailableWeekdaysFromParams,
} from './user-dsp-list-filters';

describe('user-dsp-list-filters', () => {
  describe('normalizeCountyName', () => {
    it('normalizes county labels', () => {
      expect(normalizeCountyName('Multnomah County')).toBe('multnomah');
    });
  });

  describe('normalizeAvailableWeekdays', () => {
    it('dedupes and uppercases valid weekdays', () => {
      expect(
        normalizeAvailableWeekdays(['monday', 'TUESDAY', 'MONDAY']),
      ).toEqual(['MONDAY', 'TUESDAY']);
    });
  });

  describe('resolveAvailableWeekdaysFromParams', () => {
    it('reads axios bracket query key', () => {
      expect(
        resolveAvailableWeekdaysFromParams({
          'availableWeekdays[]': 'WEDNESDAY',
        }),
      ).toEqual(['WEDNESDAY']);
    });
  });

  describe('applyUserDspListFilters', () => {
    it('adds county and gender constraints', () => {
      const andWhere = jest.fn();
      const qb = {
        andWhere,
      } as unknown as Parameters<typeof applyUserDspListFilters>[0];

      applyUserDspListFilters(qb, {
        county: 'Lane County',
        gender: 'female',
        ageMin: 25,
        ageMax: 40,
        availableWeekdays: ['MONDAY'],
        orgId: 'org-1',
      });

      expect(andWhere).toHaveBeenCalled();
      expect(andWhere.mock.calls.length).toBeGreaterThanOrEqual(4);
    });

    it('filters by care availability weekdays (quoted user alias, no legacy table)', () => {
      const andWhere = jest.fn();
      const qb = {
        andWhere,
      } as unknown as Parameters<typeof applyUserDspListFilters>[0];

      applyUserDspListFilters(qb, {
        availableWeekdays: ['MONDAY', 'TUESDAY'],
        orgId: 'org-abc',
      });

      const weekdayCall = andWhere.mock.calls.find(([clause]) =>
        String(clause).includes('dsp_care_profiles'),
      );
      expect(weekdayCall).toBeDefined();
      const sql = String(weekdayCall![0]);
      expect(sql).toContain('CARE_TIME_RANGE');
      expect(sql).toContain('cs.weekday IN (:...availableWeekdays)');
      expect(sql).toContain('"user".id');
      expect(sql).toContain('cp.org_id = :careAvailabilityOrgId');
      expect(sql).not.toContain('dsp_availability');

      expect(weekdayCall![1]).toEqual({
        availableWeekdays: ['MONDAY', 'TUESDAY'],
        careAvailabilityOrgId: 'org-abc',
      });
    });
  });
});
