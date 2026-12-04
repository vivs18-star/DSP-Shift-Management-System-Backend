import {
  assertValidShowWhenCheckedLinks,
  CarePlanLinkageError,
  hiddenLinkedItemLabels,
  normalizeShowWhenCheckedIds,
  showWhenCheckedIdsOf,
} from './care-plan-option-linkage.util';

describe('care-plan-option-linkage.util', () => {
  describe('normalizeShowWhenCheckedIds', () => {
    it('treats undefined as not provided and null as clear', () => {
      expect(normalizeShowWhenCheckedIds(undefined)).toBeUndefined();
      expect(normalizeShowWhenCheckedIds(null)).toEqual([]);
    });

    it('trims and de-duplicates ids, keeping order', () => {
      expect(normalizeShowWhenCheckedIds([' b ', 'a', 'b'])).toEqual([
        'b',
        'a',
      ]);
    });

    it('rejects non-array and non-string values', () => {
      expect(() => normalizeShowWhenCheckedIds('a')).toThrow(
        CarePlanLinkageError,
      );
      expect(() => normalizeShowWhenCheckedIds([1])).toThrow(
        CarePlanLinkageError,
      );
      expect(() => normalizeShowWhenCheckedIds([''])).toThrow(
        CarePlanLinkageError,
      );
    });
  });

  describe('showWhenCheckedIdsOf', () => {
    it('tolerates missing or malformed metadata', () => {
      expect(showWhenCheckedIdsOf({ id: 'a' })).toEqual([]);
      expect(showWhenCheckedIdsOf({ id: 'a', metadata: null })).toEqual([]);
      expect(
        showWhenCheckedIdsOf({
          id: 'a',
          metadata: { showWhenCheckedItemIds: 'x' },
        }),
      ).toEqual([]);
      expect(
        showWhenCheckedIdsOf({
          id: 'a',
          metadata: { showWhenCheckedItemIds: ['x', 3, ''] },
        }),
      ).toEqual(['x']);
    });
  });

  describe('assertValidShowWhenCheckedLinks', () => {
    const options = [
      { id: 'a', metadata: { showWhenCheckedItemIds: ['b'] } },
      { id: 'b', metadata: { showWhenCheckedItemIds: ['c'] } },
      { id: 'c', metadata: {} },
      { id: 'd', metadata: null },
    ];

    it('accepts valid links', () => {
      expect(() =>
        assertValidShowWhenCheckedLinks('d', ['a', 'c'], options),
      ).not.toThrow();
      expect(() =>
        assertValidShowWhenCheckedLinks(undefined, ['a'], options),
      ).not.toThrow();
      expect(() =>
        assertValidShowWhenCheckedLinks('a', [], options),
      ).not.toThrow();
    });

    it('rejects a self link', () => {
      expect(() =>
        assertValidShowWhenCheckedLinks('a', ['a'], options),
      ).toThrow('An item cannot reveal itself');
    });

    it('rejects unknown (deleted or other-org) items', () => {
      expect(() =>
        assertValidShowWhenCheckedLinks('a', ['zzz'], options),
      ).toThrow(CarePlanLinkageError);
    });

    it('rejects a direct cycle', () => {
      expect(() =>
        assertValidShowWhenCheckedLinks('b', ['a'], options),
      ).toThrow('loop');
    });

    it('rejects an indirect cycle', () => {
      // a -> b -> c, so c -> a closes the loop.
      expect(() =>
        assertValidShowWhenCheckedLinks('c', ['a'], options),
      ).toThrow('loop');
    });

    it('allows a diamond (shared target) that is not a cycle', () => {
      // d -> a -> b -> c and d -> c.
      expect(() =>
        assertValidShowWhenCheckedLinks('d', ['a', 'c'], options),
      ).not.toThrow();
    });
  });

  describe('hiddenLinkedItemLabels', () => {
    const options = [
      {
        id: 'bite',
        label: 'Biting Risk',
        metadata: { showWhenCheckedItemIds: ['prevent', 'report'] },
      },
      { id: 'prevent', label: 'Did you attempt to prevent it?', metadata: {} },
      {
        id: 'report',
        label: 'Would you like to file a report?',
        metadata: {},
      },
    ];

    it('hides revealed items while the trigger is unchecked', () => {
      const hidden = hiddenLinkedItemLabels(
        [
          { label: 'Biting Risk', checked: false },
          { label: 'Did you attempt to prevent it?', checked: false },
          { label: 'Would you like to file a report?', checked: false },
        ],
        options,
      );
      expect([...hidden].sort()).toEqual([
        'did you attempt to prevent it?',
        'would you like to file a report?',
      ]);
    });

    it('reveals items once the trigger is checked', () => {
      const hidden = hiddenLinkedItemLabels(
        [
          { label: 'biting risk ', checked: true },
          { label: 'Did you attempt to prevent it?', checked: false },
        ],
        options,
      );
      expect(hidden.size).toBe(0);
    });

    it('shows linked items whose trigger is not on the shift', () => {
      const hidden = hiddenLinkedItemLabels(
        [{ label: 'Did you attempt to prevent it?', checked: false }],
        options,
      );
      expect(hidden.size).toBe(0);
    });
  });
});
