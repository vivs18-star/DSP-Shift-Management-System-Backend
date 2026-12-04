import { validateSync } from 'class-validator';

import { DSP_VIEW_BLOCK_DEFAULT_ORDER } from '../dsp-view-block-order';
import { CreateOrganizationDto } from './create-organization.dto';

describe('CreateOrganizationDto dspViewBlockOrder', () => {
  const make = (value: unknown) => {
    const dto = new CreateOrganizationDto();
    (dto as { dspViewBlockOrder?: unknown }).dspViewBlockOrder = value;
    return validateSync(dto).filter(
      (error) => error.property === 'dspViewBlockOrder',
    );
  };

  it('accepts a complete permutation', () => {
    expect(make([...DSP_VIEW_BLOCK_DEFAULT_ORDER].reverse())).toEqual([]);
  });

  it('accepts omitted field', () => {
    expect(validateSync(new CreateOrganizationDto())).toEqual([]);
  });

  it('rejects a partial list', () => {
    expect(make(['notepad', 'photo']).length).toBeGreaterThan(0);
  });

  it('rejects duplicates', () => {
    const dupes = [
      'notepad',
      'notepad',
      'carePlan',
      'aiSummary',
      'shiftNotes',
      'reviewPlans',
      'reportIncident',
    ];
    expect(make(dupes).length).toBeGreaterThan(0);
  });

  it('rejects unknown ids', () => {
    const extra = [...DSP_VIEW_BLOCK_DEFAULT_ORDER.slice(0, 6), 'bogus'];
    expect(make(extra).length).toBeGreaterThan(0);
  });

  it('rejects a non-array', () => {
    expect(make('notepad').length).toBeGreaterThan(0);
  });
});
