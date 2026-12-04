import {
  shouldFireLongShiftAlert,
  buildLongShiftClockOutMessage,
} from './duration.util';

describe('shouldFireLongShiftAlert', () => {
  it('returns false when elapsed is below 17h', () => {
    expect(shouldFireLongShiftAlert(16 * 60 + 59, 0)).toBe(false);
  });

  it('returns true at exactly 17h with count 0', () => {
    expect(shouldFireLongShiftAlert(17 * 60, 0)).toBe(true);
  });

  it('returns false at 17h if count is already 1', () => {
    expect(shouldFireLongShiftAlert(17 * 60, 1)).toBe(false);
  });

  it('returns false at 17h14 when count is 1', () => {
    expect(shouldFireLongShiftAlert(17 * 60 + 14, 1)).toBe(false);
  });

  it('returns true at 17h15 when count is 1', () => {
    expect(shouldFireLongShiftAlert(17 * 60 + 15, 1)).toBe(true);
  });

  it('returns true at 17h30 when count is 2', () => {
    expect(shouldFireLongShiftAlert(17 * 60 + 30, 2)).toBe(true);
  });

  it('returns false at 17h30 when count is already 3', () => {
    expect(shouldFireLongShiftAlert(17 * 60 + 30, 3)).toBe(false);
  });

  it('handles very long shifts (24h+)', () => {
    const elapsed = 24 * 60;
    expect(shouldFireLongShiftAlert(elapsed, 28)).toBe(true);
    expect(shouldFireLongShiftAlert(elapsed, 29)).toBe(false);
  });
});

describe('buildLongShiftClockOutMessage', () => {
  it('includes client name and asks to clock out', () => {
    const msg = buildLongShiftClockOutMessage('John Doe', 17 * 60 + 30);
    expect(msg).toContain('John Doe');
    expect(msg).toContain('17h 30m');
    expect(msg).toContain('Please clock out');
  });

  it('uses fallback for empty client name', () => {
    const msg = buildLongShiftClockOutMessage('', 17 * 60);
    expect(msg).toContain('your client');
  });
});
