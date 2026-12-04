import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import {
  ALL_SHIFT_STATUSES,
  assertShiftEditAllowed,
} from './visit-status-transition.util';

describe('shift status transitions (MED-BUG-06)', () => {
  it('locks an approved shift against any edit', () => {
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.APPROVED, undefined),
    ).toThrow(/approved for billing/);
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.APPROVED, SHIFT_STATUS.COMPLETED),
    ).toThrow(BadRequestException);
  });

  it('does not let a client set APPROVED or REJECTED directly', () => {
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.COMPLETED, SHIFT_STATUS.APPROVED),
    ).toThrow(/cannot be set to APPROVED/);
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.COMPLETED, SHIFT_STATUS.REJECTED),
    ).toThrow(BadRequestException);
  });

  it('allows the normal shift lifecycle and plain field edits', () => {
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.SCHEDULED, SHIFT_STATUS.RUNNING),
    ).not.toThrow();
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.RUNNING, SHIFT_STATUS.COMPLETED),
    ).not.toThrow();
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.REJECTED, SHIFT_STATUS.COMPLETED),
    ).not.toThrow();
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.COMPLETED, SHIFT_STATUS.COMPLETED),
    ).not.toThrow();
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.REJECTED, undefined),
    ).not.toThrow();
  });

  it('rejects a transition outside the table', () => {
    expect(() =>
      assertShiftEditAllowed(SHIFT_STATUS.COMPLETED, SHIFT_STATUS.SCHEDULED),
    ).toThrow(/cannot be changed/);
  });

  it('lists every known status for DTO validation', () => {
    expect(ALL_SHIFT_STATUSES).toEqual(
      expect.arrayContaining(Object.values(SHIFT_STATUS)),
    );
    expect(ALL_SHIFT_STATUSES).not.toContain('anything');
  });
});
