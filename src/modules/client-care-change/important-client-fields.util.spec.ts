import {
  filterImportantChangedFields,
  hasImportantClientChanges,
} from './important-client-fields.util';

describe('important-client-fields.util', () => {
  it('filters out non-important patient fields', () => {
    const filtered = filterImportantChangedFields({
      firstName: { oldValue: 'A', newValue: 'B' },
      notes: { oldValue: 'old', newValue: 'new' },
    });
    expect(filtered).toEqual({
      notes: { oldValue: 'old', newValue: 'new' },
    });
  });

  it('ignores care plan label reorder-only diffs', () => {
    const labels = [
      { id: '1', label: 'Task A', actionable: false },
      { id: '2', label: 'Task B', actionable: false },
    ];
    const filtered = filterImportantChangedFields({
      carePlanLabels: {
        oldValue: labels,
        newValue: [labels[1], labels[0]],
      },
    });
    expect(Object.keys(filtered)).toHaveLength(0);
  });

  it('reports important changes', () => {
    expect(
      hasImportantClientChanges({
        medicationSupportRequired: { oldValue: false, newValue: true },
      }),
    ).toBe(true);
  });
});
