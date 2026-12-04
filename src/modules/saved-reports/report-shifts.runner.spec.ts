import {
  applyShiftFilters,
  applyShiftOrder,
  formatCarePlanValue,
} from './report-shifts.runner';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';

const mockQuery = () => {
  const query = {
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
  };
  return query;
};

describe('applyShiftFilters', () => {
  it('does not add DSP or Client id filters when those fields are empty', () => {
    const query = mockQuery();
    applyShiftFilters(query as never, [], {});
    expect(query.andWhere).not.toHaveBeenCalled();
  });

  it('does not add DSP or Client id filters when All is selected', () => {
    const query = mockQuery();
    applyShiftFilters(
      query as never,
      [
        { field: 'dspName', op: 'in', value: ['all'] },
        { field: 'clientName', op: 'in', value: ['all'] },
      ],
      {},
    );
    expect(query.andWhere).not.toHaveBeenCalled();
  });

  it('filters to the selected DSP and Client ids', () => {
    const query = mockQuery();
    applyShiftFilters(
      query as never,
      [
        { field: 'dspName', op: 'in', value: ['dsp-1'] },
        { field: 'clientName', op: 'in', value: ['client-2'] },
      ],
      {},
    );
    expect(query.andWhere).toHaveBeenCalledWith('visit.dspId IN (:...dspIds)', {
      dspIds: ['dsp-1'],
    });
    expect(query.andWhere).toHaveBeenCalledWith(
      'visit.clientId IN (:...clientIds)',
      { clientIds: ['client-2'] },
    );
  });

  it('applies a date range only when start or end is provided', () => {
    const query = mockQuery();
    applyShiftFilters(
      query as never,
      [{ field: 'startedAt', op: 'between', value: ['2026-10-01', ''] }],
      {},
    );
    expect(query.andWhere).toHaveBeenCalledTimes(1);
    expect(query.andWhere.mock.calls[0][0]).toContain(
      'visit.dateOfService, visit.startedAt',
    );
  });
});

describe('applyShiftOrder', () => {
  it('groups by DSP first and last name', () => {
    const query = mockQuery();
    expect(applyShiftOrder(query as never, 'dspName', 'asc', true)).toBe(true);
    expect(query.orderBy).toHaveBeenCalledWith('dsp.firstName', 'ASC');
    expect(query.addOrderBy).toHaveBeenCalledWith('dsp.lastName', 'ASC');
  });

  it('returns false when no field is selected', () => {
    const query = mockQuery();
    expect(applyShiftOrder(query as never, undefined, 'desc', true)).toBe(
      false,
    );
    expect(query.orderBy).not.toHaveBeenCalled();
  });
});

describe('formatCarePlanValue', () => {
  it('returns empty string when the field was not completed', () => {
    expect(formatCarePlanValue(null)).toBe('');
  });

  it('keeps status, comment, and completed time in one column', () => {
    const item = {
      status: 'COMPLETED',
      comment: 'Given at 2pm',
      completedAt: new Date('2026-10-01T18:00:00.000Z'),
    } as ShiftCarePlanItem;
    expect(formatCarePlanValue(item)).toContain('COMPLETED');
    expect(formatCarePlanValue(item)).toContain('Given at 2pm');
  });
});
