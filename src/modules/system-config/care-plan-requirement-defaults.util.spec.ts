import {
  categoryRequirementDefaults,
  resolveCarePlanOptionRequirements,
} from './care-plan-requirement-defaults.util';

describe('care-plan-requirement-defaults.util', () => {
  describe('categoryRequirementDefaults', () => {
    it('defaults both settings to false', () => {
      expect(categoryRequirementDefaults(null)).toEqual({
        timeRequired: false,
        notesRequired: false,
      });
      expect(
        categoryRequirementDefaults({ timeRequired: 'yes', notesRequired: 1 }),
      ).toEqual({ timeRequired: false, notesRequired: false });
    });

    it('reads the category values', () => {
      expect(
        categoryRequirementDefaults({ timeRequired: true, notesRequired: true }),
      ).toEqual({ timeRequired: true, notesRequired: true });
    });
  });

  describe('resolveCarePlanOptionRequirements', () => {
    const category = {
      key: 'CHECKLIST',
      timeRequired: true,
      notesRequired: false,
    };

    it('inherits the category defaults for a new item without values', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: { categoryKey: 'CHECKLIST' },
          existingMetadata: null,
          categoryMetadata: category,
          categoryChanged: false,
        }),
      ).toEqual({ timeRequired: true, notesRequired: false });
    });

    it('lets an explicit per-item value override the category', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: { timeRequired: false, notesRequired: true },
          existingMetadata: null,
          categoryMetadata: category,
          categoryChanged: false,
        }),
      ).toEqual({ timeRequired: false, notesRequired: true });
    });

    it('keeps stored item values when the request omits them', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: { categoryKey: 'CHECKLIST' },
          existingMetadata: { timeRequired: false, notesRequired: true },
          categoryMetadata: category,
          categoryChanged: false,
        }),
      ).toEqual({ timeRequired: false, notesRequired: true });
    });

    it('inherits for stored items that never had a value', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: undefined,
          existingMetadata: { categoryKey: 'CHECKLIST' },
          categoryMetadata: category,
          categoryChanged: false,
        }),
      ).toEqual({ timeRequired: true, notesRequired: false });
    });

    it('re-inherits from the new category when an item moves', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: { categoryKey: 'OTHER_CAT' },
          existingMetadata: { timeRequired: false, notesRequired: false },
          categoryMetadata: { timeRequired: true, notesRequired: true },
          categoryChanged: true,
        }),
      ).toEqual({ timeRequired: true, notesRequired: true });
    });

    it('resets to the category default when the request sends null', () => {
      expect(
        resolveCarePlanOptionRequirements({
          requestMetadata: { timeRequired: null, notesRequired: true },
          existingMetadata: { timeRequired: false, notesRequired: false },
          categoryMetadata: category,
          categoryChanged: false,
        }),
      ).toEqual({ timeRequired: true, notesRequired: true });
    });
  });
});
