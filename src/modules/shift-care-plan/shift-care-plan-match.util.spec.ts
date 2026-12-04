import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';
import {
  buildShiftCarePlanItemDefinitionSignature,
  shiftCarePlanItemDefinitionsMatch,
  sortItemsByDefinitionSignature,
} from './shift-care-plan-match.util';

const baseItem = {
  sourceLabelKey: 'label-1',
  label: 'Medication',
  frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
  intervalHours: null,
  timesPerDay: null,
  commentRequired: false,
};

describe('shift-care-plan-match.util', () => {
  describe('buildShiftCarePlanItemDefinitionSignature', () => {
    it('normalizes null interval and timesPerDay', () => {
      const sig = buildShiftCarePlanItemDefinitionSignature(baseItem);
      expect(sig).toContain('"intervalHours":null');
      expect(sig).toContain('"timesPerDay":null');
    });

    it('excludes commentRequired, which is per-shift derived state', () => {
      const sig = buildShiftCarePlanItemDefinitionSignature(baseItem);
      expect(sig).not.toContain('commentRequired');
    });
  });

  describe('shiftCarePlanItemDefinitionsMatch', () => {
    it('returns true for identical multisets regardless of order', () => {
      const a = [
        baseItem,
        { ...baseItem, sourceLabelKey: 'label-2', label: 'Safety' },
      ];
      const b = [...a].reverse();
      expect(shiftCarePlanItemDefinitionsMatch(a, b)).toBe(true);
    });

    it('returns false when counts differ', () => {
      expect(shiftCarePlanItemDefinitionsMatch([baseItem], [])).toBe(false);
    });

    it('returns false when a field value differs', () => {
      const prior = [baseItem];
      const current = [{ ...baseItem, timesPerDay: 2 }];
      expect(shiftCarePlanItemDefinitionsMatch(current, prior)).toBe(false);
    });

    it('returns false when duplicate sourceLabelKey counts differ', () => {
      const prior = [
        baseItem,
        { ...baseItem, sourceLabelKey: 'label-1', timesPerDay: 1 },
      ];
      const current = [baseItem];
      expect(shiftCarePlanItemDefinitionsMatch(current, prior)).toBe(false);
    });

    it('matches a carried-forward row against the same label when it was due', () => {
      // A not-due row is built with commentRequired forced to false, while the
      // same label in the prior shift was built with the configured value.
      // Label config equality is already proven by sourceCarePlanLabelsHash.
      const prior = [{ ...baseItem, commentRequired: true }];
      const current = [{ ...baseItem, commentRequired: false }];
      expect(shiftCarePlanItemDefinitionsMatch(current, prior)).toBe(true);
    });
  });

  describe('sortItemsByDefinitionSignature', () => {
    it('sorts deterministically by signature', () => {
      const items = [
        { ...baseItem, sourceLabelKey: 'z', label: 'Zebra' },
        { ...baseItem, sourceLabelKey: 'a', label: 'Alpha' },
      ];
      const sorted = sortItemsByDefinitionSignature(items);
      expect(sorted[0].label).toBe('Alpha');
      expect(sorted[1].label).toBe('Zebra');
    });
  });
});
