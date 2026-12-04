import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_MAX_CONCURRENT_CLIENT_SLOTS,
  assertEndAfterStart,
  evaluateClientTimeOverlap,
  maxConcurrentSlotsForClient,
} from './visit-time-overlap.util';

describe('maxConcurrentSlotsForClient', () => {
  it('is 1 when both care toggles are off', () => {
    expect(maxConcurrentSlotsForClient({})).toBe(1);
    expect(maxConcurrentSlotsForClient(null)).toBe(1);
    expect(maxConcurrentSlotsForClient(undefined)).toBe(1);
  });

  it('is 2 when only 2:1 is on', () => {
    expect(maxConcurrentSlotsForClient({ allowTwoToOneCare: true })).toBe(2);
  });

  it('is 3 when 3:1 is on', () => {
    expect(
      maxConcurrentSlotsForClient({
        allowTwoToOneCare: true,
        allowThreeToOneCare: true,
      }),
    ).toBe(3);
  });
});

describe('evaluateClientTimeOverlap', () => {
  it('uses 1:1 as the default concurrent slot cap', () => {
    expect(DEFAULT_MAX_CONCURRENT_CLIENT_SLOTS).toBe(1);
  });

  it('soft-flags a single overlapping peer when the client is 1:1', () => {
    expect(evaluateClientTimeOverlap(1)).toEqual({ hasOverlap: true });
    expect(
      evaluateClientTimeOverlap(1, maxConcurrentSlotsForClient(null)),
    ).toEqual({ hasOverlap: true });
  });

  it('does not soft-flag a single overlapping peer when the client allows 2:1', () => {
    expect(evaluateClientTimeOverlap(1, 2)).toEqual({ hasOverlap: false });
    expect(
      evaluateClientTimeOverlap(
        1,
        maxConcurrentSlotsForClient({ allowTwoToOneCare: true }),
      ),
    ).toEqual({ hasOverlap: false });
  });

  it('soft-flags when overlapping peers meet or exceed the concurrent slot cap', () => {
    expect(evaluateClientTimeOverlap(2, 2)).toEqual({ hasOverlap: true });
    expect(
      evaluateClientTimeOverlap(
        2,
        maxConcurrentSlotsForClient({ allowTwoToOneCare: true }),
      ),
    ).toEqual({ hasOverlap: true });
    expect(evaluateClientTimeOverlap(5)).toEqual({ hasOverlap: true });
    expect(
      evaluateClientTimeOverlap(
        5,
        maxConcurrentSlotsForClient({ allowTwoToOneCare: true }),
      ),
    ).toEqual({ hasOverlap: true });
  });

  it('does not soft-flag when there are no overlapping peers', () => {
    expect(evaluateClientTimeOverlap(0, 1)).toEqual({ hasOverlap: false });
  });
});

describe('assertEndAfterStart (HIGH-BUG-06)', () => {
  it('rejects a clock-out at or before the clock-in', () => {
    const start = new Date('2026-08-24T10:00:00Z');
    expect(() => assertEndAfterStart(start, start)).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertEndAfterStart(start, new Date('2026-08-24T09:00:00Z')),
    ).toThrow(BadRequestException);
  });

  it('accepts a later clock-out and ignores missing values', () => {
    expect(() =>
      assertEndAfterStart('2026-08-24T10:00:00Z', '2026-08-24T11:00:00Z'),
    ).not.toThrow();
    expect(() => assertEndAfterStart(null, new Date())).not.toThrow();
    expect(() => assertEndAfterStart(new Date(), undefined)).not.toThrow();
  });
});
