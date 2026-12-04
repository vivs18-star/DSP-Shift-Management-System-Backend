import {
  extractCarePlanCoverage,
  getMissingCarePlansFromCoverage,
} from './care-plan-align.util';

describe('care-plan-align.util', () => {
  describe('extractCarePlanCoverage', () => {
    it('returns coverage map from nested data response', () => {
      const coverage = extractCarePlanCoverage({
        data: {
          care_plan_coverage: {
            Hygiene: true,
            Nutrition: false,
          },
        },
      });

      expect(coverage).toEqual({
        Hygiene: true,
        Nutrition: false,
      });
    });
  });

  describe('getMissingCarePlansFromCoverage', () => {
    it('returns only false coverage keys', () => {
      expect(
        getMissingCarePlansFromCoverage({
          Hygiene: true,
          Nutrition: false,
          Mobility: false,
        }),
      ).toEqual(['Nutrition', 'Mobility']);
    });
  });
});
