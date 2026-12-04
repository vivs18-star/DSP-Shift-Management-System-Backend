import {
  carePlanOptionChildIds,
  carePlanOptionParentIds,
  carePlanOptionParentsError,
  requestedCarePlanOptionParentIds,
  sameCarePlanOptionParentIds,
  withCarePlanOptionParentIds,
} from './care-plan-option-parents.util';

describe('care-plan-option-parents.util', () => {
  const adl = {
    id: 'adl',
    metadata: { isParent: true, categoryKey: 'SUPPORT_NEEDS_ADL_IADL' },
  };
  const dressing = {
    id: 'dress',
    metadata: {
      isParent: true,
      categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
      parentIds: ['adl'],
      parentId: 'adl',
    },
  };
  const behaviors = {
    id: 'beh',
    metadata: { isParent: true, categoryKey: 'SUPPORT_NEEDS_ADL_IADL' },
  };
  const plain = {
    id: 'comm',
    metadata: { isParent: false, categoryKey: 'SUPPORT_NEEDS_ADL_IADL' },
  };
  const checklistParent = {
    id: 'chk',
    metadata: { isParent: true, categoryKey: 'CHECKLIST' },
  };
  const transfer = {
    id: 'transfer',
    metadata: {
      categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
      parentIds: ['beh', 'dress'],
      parentId: 'beh',
    },
  };
  const options = [adl, dressing, behaviors, plain, checklistParent, transfer];

  describe('carePlanOptionParentIds', () => {
    it('reads parentIds and falls back to the legacy parentId', () => {
      expect(carePlanOptionParentIds({ parentIds: ['a', 'b'] })).toEqual([
        'a',
        'b',
      ]);
      expect(carePlanOptionParentIds({ parentId: 'a' })).toEqual(['a']);
      expect(
        carePlanOptionParentIds({ parentIds: ['a', ' b ', 'a'], parentId: 'b' }),
      ).toEqual(['a', 'b']);
      expect(carePlanOptionParentIds(null)).toEqual([]);
      expect(carePlanOptionParentIds({ parentId: null })).toEqual([]);
    });
  });

  describe('withCarePlanOptionParentIds', () => {
    it('derives parentIds from a legacy parentId, leaving the input as is', () => {
      const legacy = { parentId: 'beh', isParent: false };
      expect(withCarePlanOptionParentIds('transfer', legacy)).toEqual({
        parentId: 'beh',
        isParent: false,
        parentIds: ['beh'],
      });
      expect(legacy).toEqual({ parentId: 'beh', isParent: false });
    });

    it('derives an empty list for rows without a parent or self-parented rows', () => {
      expect(withCarePlanOptionParentIds('x', { parentId: null })).toEqual({
        parentId: null,
        parentIds: [],
      });
      expect(withCarePlanOptionParentIds('x', { parentId: 'x' })).toEqual({
        parentId: 'x',
        parentIds: [],
      });
    });

    it('keeps rows that already store parentIds as they are', () => {
      const current = { parentIds: ['a', 'b'], parentId: 'a' };
      expect(withCarePlanOptionParentIds('x', current)).toBe(current);
      expect(withCarePlanOptionParentIds('x', null)).toBeNull();
    });
  });

  describe('requestedCarePlanOptionParentIds', () => {
    it('prefers parentIds and maps legacy parentId', () => {
      expect(
        requestedCarePlanOptionParentIds({ parentIds: ['a', 'b', 'a'] }),
      ).toEqual(['a', 'b']);
      expect(requestedCarePlanOptionParentIds({ parentId: 'a' })).toEqual([
        'a',
      ]);
      expect(requestedCarePlanOptionParentIds({ parentId: null })).toEqual([]);
      expect(requestedCarePlanOptionParentIds({ parentIds: null })).toEqual(
        [],
      );
      expect(requestedCarePlanOptionParentIds({ label: 'x' })).toBeUndefined();
    });

    it('rejects malformed values', () => {
      expect(() =>
        requestedCarePlanOptionParentIds({ parentIds: 'a' }),
      ).toThrow();
      expect(() =>
        requestedCarePlanOptionParentIds({ parentIds: [1] }),
      ).toThrow();
      expect(() => requestedCarePlanOptionParentIds({ parentId: 3 })).toThrow();
    });
  });

  it('compares parent lists regardless of order', () => {
    expect(sameCarePlanOptionParentIds(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameCarePlanOptionParentIds(['a'], ['a', 'b'])).toBe(false);
  });

  describe('carePlanOptionParentsError', () => {
    const base = {
      categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
      options,
      maxDepth: 3,
    };

    it('accepts several valid parents', () => {
      expect(
        carePlanOptionParentsError({
          ...base,
          selfId: 'transfer',
          parentIds: ['beh', 'dress'],
        }),
      ).toBeNull();
      expect(
        carePlanOptionParentsError({ ...base, parentIds: ['beh', 'dress'] }),
      ).toBeNull();
    });

    it('rejects self-reference', () => {
      expect(
        carePlanOptionParentsError({
          ...base,
          selfId: 'beh',
          parentIds: ['dress', 'beh'],
        }),
      ).toBe('An item cannot be its own parent');
    });

    it('rejects parents that are not parent items or are missing', () => {
      expect(
        carePlanOptionParentsError({ ...base, parentIds: ['beh', 'comm'] }),
      ).toBe('Selected parent must be marked as a parent item');
      expect(
        carePlanOptionParentsError({ ...base, parentIds: ['nope'] }),
      ).toBe('Parent item not found');
    });

    it('rejects parents from another category', () => {
      expect(
        carePlanOptionParentsError({ ...base, parentIds: ['beh', 'chk'] }),
      ).toBe('Parent item must belong to the same category');
    });

    it('rejects cycles', () => {
      // Moving ADLs under Dressing (its own child) would loop.
      expect(
        carePlanOptionParentsError({
          ...base,
          selfId: 'adl',
          parentIds: ['beh', 'dress'],
        }),
      ).toBe('An item cannot be moved under one of its own sub-items');
    });

    it('enforces the depth limit across every parent', () => {
      const deepChild = {
        id: 'deep',
        metadata: {
          isParent: true,
          categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
          parentIds: [],
        },
      };
      const grandChild = {
        id: 'grand',
        metadata: {
          categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
          parentIds: ['deep'],
        },
      };
      expect(
        carePlanOptionParentsError({
          ...base,
          options: [...options, deepChild, grandChild],
          selfId: 'deep',
          // Behaviors is top level (fine), Dressing is level 2 (too deep).
          parentIds: ['beh', 'dress'],
        }),
      ).toBe('Care supports items can only be nested 3 levels deep');
    });
  });

  it('lists the children of a parent across multiple parents', () => {
    expect(carePlanOptionChildIds('beh', options)).toEqual(['transfer']);
    expect(carePlanOptionChildIds('dress', options)).toEqual(['transfer']);
    expect(carePlanOptionChildIds('adl', options)).toEqual(['dress']);
  });
});
