import {
  buildCarePlanStructuredDiff,
  carePlanLabelsMateriallyChanged,
} from './care-plan-diff.util';
import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';

describe('care-plan-diff.util', () => {
  const baseLabel = {
    id: 'label-1',
    label: 'Morning meds',
    actionable: true,
    frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
    commentRequired: false,
    timeRequired: false,
    category: 'CHECKLIST',
  };

  it('detects added and removed care plan items', () => {
    const diff = buildCarePlanStructuredDiff(
      [baseLabel],
      [{ ...baseLabel, id: 'label-2', label: 'Evening meds' }],
    );
    expect(diff?.removed).toHaveLength(1);
    expect(diff?.added).toHaveLength(1);
    expect(diff?.modified).toHaveLength(0);
  });

  it('detects modified fields on an existing item', () => {
    const diff = buildCarePlanStructuredDiff(
      [baseLabel],
      [{ ...baseLabel, actionable: false }],
    );
    expect(diff?.modified).toHaveLength(1);
    expect(diff?.modified[0].changes.actionable).toEqual({
      oldValue: true,
      newValue: false,
    });
  });

  it('ignores reorder-only changes for material change detection', () => {
    const a = { ...baseLabel, id: 'a' };
    const b = { ...baseLabel, id: 'b', label: 'B task' };
    expect(
      carePlanLabelsMateriallyChanged([a, b], [b, a]),
    ).toBe(false);
  });

  it('detects substantive care plan changes', () => {
    expect(
      carePlanLabelsMateriallyChanged([baseLabel], [{ ...baseLabel, label: 'Updated' }]),
    ).toBe(true);
  });
});
