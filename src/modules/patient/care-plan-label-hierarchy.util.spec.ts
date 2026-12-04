import {
  catalogParentIdsWithChildren,
  findNonAssignableCarePlanLabels,
  nonAssignableCatalogLabels,
  optionParentIds,
} from './care-plan-label-hierarchy.util';

describe('care-plan-label-hierarchy.util', () => {
  const options = [
    { id: 'adl', label: 'ADLs & IADLs', metadata: { isParent: true } },
    {
      id: 'dress',
      label: 'Dressing',
      metadata: { parentId: 'adl', isParent: true },
    },
    { id: 'mob', label: 'Mobility', metadata: { parentId: 'dress' } },
    { id: 'comm', label: 'Communication', metadata: {} },
  ];

  it('detects parents that have children', () => {
    expect([...catalogParentIdsWithChildren(options)].sort()).toEqual([
      'adl',
      'dress',
    ]);
    expect([...nonAssignableCatalogLabels(options)].sort()).toEqual([
      'adls & iadls',
      'dressing',
    ]);
  });

  it('flags actionable labels that match parent catalog options', () => {
    expect(
      findNonAssignableCarePlanLabels(
        [
          { label: 'ADLs & IADLs', actionable: true },
          { label: 'Mobility', actionable: true },
          { label: 'Dressing', actionable: false },
        ],
        options,
      ),
    ).toEqual(['ADLs & IADLs']);
  });

  it('treats every parent of a multi-parent item as having children', () => {
    const multi = [
      { id: 'beh', label: 'Behaviors', metadata: { isParent: true } },
      { id: 'dress', label: 'Dressing', metadata: { isParent: true } },
      {
        id: 'transfer',
        label: 'Transferring and Positioning',
        metadata: { parentIds: ['beh', 'dress'], parentId: 'beh' },
      },
    ];
    expect(optionParentIds(multi[2])).toEqual(['beh', 'dress']);
    expect([...catalogParentIdsWithChildren(multi)].sort()).toEqual([
      'beh',
      'dress',
    ]);
    expect(
      findNonAssignableCarePlanLabels(
        [{ label: 'Transferring and Positioning', actionable: true }],
        multi,
      ),
    ).toEqual([]);
  });
});
