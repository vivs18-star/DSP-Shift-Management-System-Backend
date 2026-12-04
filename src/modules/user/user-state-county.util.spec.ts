import { resolveUserLocationFields } from './user-state-county.util';

describe('resolveUserLocationFields', () => {
  it('keeps home address state/county when stateCounties coverage is also provided', () => {
    const result = resolveUserLocationFields({
      state: 'Texas',
      county: 'Travis County',
      stateCounties: [
        { state: 'Alaska', counties: ['Aleutians West Census Area'] },
        { state: 'Alabama', counties: ['Autauga County'] },
      ],
    });

    expect(result.state).toBe('Texas');
    expect(result.county).toBe('Travis County');
    expect(result.stateCounties).toEqual([
      { state: 'Alaska', counties: ['Aleutians West Census Area'] },
      { state: 'Alabama', counties: ['Autauga County'] },
    ]);
  });

  it('does not copy coverage counties into home county when address state is set', () => {
    const result = resolveUserLocationFields({
      state: 'Alabama',
      stateCounties: [
        { state: 'Alabama', counties: ['Autauga County', 'Baldwin County'] },
      ],
    });

    expect(result.state).toBe('Alabama');
    expect(result.county).toBeNull();
  });

  it('falls back to flattened state/county when only stateCounties is provided', () => {
    const result = resolveUserLocationFields({
      stateCounties: [
        { state: 'Alaska', counties: ['Anchorage Municipality'] },
      ],
    });

    expect(result.state).toBe('Alaska');
    expect(result.county).toBe('Anchorage Municipality');
  });
});
