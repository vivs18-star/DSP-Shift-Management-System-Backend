import {
  findBreakSequenceError,
  isOnBreak,
  resolveCapturedAt,
} from './offline-break.util';

const at = (iso: string) => new Date(iso);

describe('offline break util', () => {
  it('tracks whether the shift is on break from the latest break log', () => {
    expect(isOnBreak([])).toBe(false);
    expect(
      isOnBreak([
        { status: 'BREAK_START', timestamp: at('2026-01-01T10:00Z') },
      ]),
    ).toBe(true);
    expect(
      isOnBreak([
        { status: 'BREAK_END', timestamp: at('2026-01-01T10:15Z') },
        { status: 'BREAK_START', timestamp: at('2026-01-01T10:00Z') },
      ]),
    ).toBe(false);
  });

  it('accepts alternating breaks, including an open one at the end', () => {
    expect(
      findBreakSequenceError([
        { status: 'START', timestamp: at('2026-01-01T09:00Z') },
        { status: 'BREAK_START', timestamp: at('2026-01-01T10:00Z') },
        { status: 'LUNCH_START', timestamp: at('2026-01-01T10:05Z') },
        { status: 'BREAK_END', timestamp: at('2026-01-01T10:15Z') },
        { status: 'BREAK_START', timestamp: at('2026-01-01T11:00Z') },
      ]),
    ).toBeNull();
  });

  it('rejects a break end with no open break and a double start', () => {
    expect(
      findBreakSequenceError([
        { status: 'BREAK_END', timestamp: at('2026-01-01T10:15Z') },
      ]),
    ).toMatch(/started before ending/);
    expect(
      findBreakSequenceError([
        { status: 'BREAK_START', timestamp: at('2026-01-01T10:00Z') },
        { status: 'BREAK_START', timestamp: at('2026-01-01T10:10Z') },
      ]),
    ).toMatch(/End the active break/);
  });

  it('uses the captured time and falls back to now when missing or invalid', () => {
    const now = at('2026-01-01T12:00:00Z');
    expect(resolveCapturedAt('2026-01-01T10:00:00Z', now).toISOString()).toBe(
      '2026-01-01T10:00:00.000Z',
    );
    expect(resolveCapturedAt(undefined, now)).toBe(now);
    expect(resolveCapturedAt('not a date', now)).toBe(now);
  });
});
