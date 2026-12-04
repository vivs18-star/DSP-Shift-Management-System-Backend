import { buildUpcomingDays } from './analytics-windows.util';

describe('buildUpcomingDays', () => {
  it('returns seven consecutive calendar days starting today', () => {
    const now = new Date(2026, 8, 15, 10, 0, 0);
    const days = buildUpcomingDays(7, now);
    expect(days).toHaveLength(7);
    expect(days[0].isoDate).toBe('2026-09-15');
    expect(days[6].isoDate).toBe('2026-09-21');
  });
});
