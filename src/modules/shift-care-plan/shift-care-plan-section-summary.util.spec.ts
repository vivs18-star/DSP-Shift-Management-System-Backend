import {
  categoriesMissingSectionSummary,
  isOneSummaryCategory,
  mergeSectionSummaries,
  oneSummaryCategoryKeysFromConfigs,
} from './shift-care-plan-section-summary.util';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';

const config = (
  metadata: SystemConfig['metadata'],
  isActive = true,
): Pick<SystemConfig, 'metadata' | 'isActive'> => ({ metadata, isActive });

describe('shift-care-plan-section-summary.util', () => {
  describe('oneSummaryCategoryKeysFromConfigs', () => {
    it('returns only active categories with the flag enabled', () => {
      expect(
        oneSummaryCategoryKeysFromConfigs([
          config({ key: 'checklist', oneSummaryForSection: true }),
          config({ key: 'GOALS', oneSummaryForSection: false }),
          config({ key: 'RISKS' }),
          config({ key: 'OLD', oneSummaryForSection: true }, false),
          config(null),
        ]),
      ).toEqual(['CHECKLIST']);
    });

    it('defaults to no categories when nothing is flagged', () => {
      expect(oneSummaryCategoryKeysFromConfigs([])).toEqual([]);
    });
  });

  describe('isOneSummaryCategory', () => {
    it('matches case-insensitively and defaults blank to CHECKLIST', () => {
      expect(isOneSummaryCategory(['CHECKLIST'], 'checklist')).toBe(true);
      expect(isOneSummaryCategory(['CHECKLIST'], null)).toBe(true);
      expect(isOneSummaryCategory(['CHECKLIST'], 'GOALS')).toBe(false);
      expect(isOneSummaryCategory(null, 'CHECKLIST')).toBe(false);
    });
  });

  describe('mergeSectionSummaries', () => {
    it('merges, trims and normalizes keys', () => {
      expect(
        mergeSectionSummaries({ GOALS: 'old' }, { checklist: '  helped  ' }),
      ).toEqual({ GOALS: 'old', CHECKLIST: 'helped' });
    });

    it('clears a summary on null or blank and returns null when empty', () => {
      expect(mergeSectionSummaries({ CHECKLIST: 'x' }, { CHECKLIST: '' })).toBe(
        null,
      );
      expect(
        mergeSectionSummaries({ CHECKLIST: 'x' }, { CHECKLIST: null }),
      ).toBe(null);
    });

    it('rejects non-text values', () => {
      expect(() => mergeSectionSummaries(null, { CHECKLIST: 5 })).toThrow();
    });
  });

  describe('categoriesMissingSectionSummary', () => {
    const items = [
      { category: 'CHECKLIST', status: 'COMPLETED', commentRequired: true },
      { category: 'GOALS', status: 'COMPLETED', commentRequired: true },
    ];

    it('requires a summary only for flagged categories with completed items', () => {
      expect(
        categoriesMissingSectionSummary(items, ['CHECKLIST'], null),
      ).toEqual(['CHECKLIST']);
    });

    it('is satisfied once a summary is stored', () => {
      expect(
        categoriesMissingSectionSummary(items, ['CHECKLIST'], {
          CHECKLIST: 'Supported all items',
        }),
      ).toEqual([]);
    });

    it('does not require a summary when nothing is selected', () => {
      expect(
        categoriesMissingSectionSummary(
          [{ category: 'CHECKLIST', status: 'PENDING', commentRequired: true }],
          ['CHECKLIST'],
          null,
        ),
      ).toEqual([]);
    });

    it('does not require a summary when notes are not required', () => {
      expect(
        categoriesMissingSectionSummary(
          [
            {
              category: 'CHECKLIST',
              status: 'COMPLETED',
              commentRequired: false,
            },
          ],
          ['CHECKLIST'],
          null,
        ),
      ).toEqual([]);
    });
  });
});
