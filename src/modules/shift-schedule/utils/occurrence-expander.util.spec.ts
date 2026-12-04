import {
  combineDateAndTime,
  expandOccurrences,
  isOvernightTimeWindow,
  resolveOccurrenceWindow,
} from './occurrence-expander.util';

describe('expandOccurrences', () => {
  it('expands WEEKLY on Mon/Wed between dates', () => {
    const dates = expandOccurrences(
      {
        frequency: 'WEEKLY',
        interval: 1,
        daysOfWeek: [1, 3],
        startDate: '2026-06-01',
        endDate: '2026-06-30',
      },
      new Date(2026, 5, 1),
      new Date(2026, 5, 30),
    );
    expect(dates).toContain('2026-06-01');
    expect(dates).toContain('2026-06-03');
    expect(dates).not.toContain('2026-06-02');
  });

  it('skips dates in skipSet', () => {
    const dates = expandOccurrences(
      {
        frequency: 'DAILY',
        interval: 1,
        startDate: '2026-06-01',
        endDate: '2026-06-05',
      },
      new Date(2026, 5, 1),
      new Date(2026, 5, 5),
      new Set(['2026-06-03']),
    );
    expect(dates).toEqual([
      '2026-06-01',
      '2026-06-02',
      '2026-06-04',
      '2026-06-05',
    ]);
  });

  it('expands BIWEEKLY on selected weekdays', () => {
    const dates = expandOccurrences(
      {
        frequency: 'BIWEEKLY',
        interval: 2,
        daysOfWeek: [1],
        startDate: '2026-06-01',
        endDate: '2026-06-30',
      },
      new Date(2026, 5, 1),
      new Date(2026, 5, 30),
    );
    expect(dates).toContain('2026-06-01');
    expect(dates).not.toContain('2026-06-08');
    expect(dates).toContain('2026-06-15');
  });

  it('expands EVERY_N_DAYS', () => {
    const dates = expandOccurrences(
      {
        frequency: 'EVERY_N_DAYS',
        interval: 3,
        startDate: '2026-06-01',
        endDate: '2026-06-10',
      },
      new Date(2026, 5, 1),
      new Date(2026, 5, 10),
    );
    expect(dates).toEqual([
      '2026-06-01',
      '2026-06-04',
      '2026-06-07',
      '2026-06-10',
    ]);
  });
});

describe('combineDateAndTime', () => {
  it('combines date and HH:mm in local time', () => {
    const dt = combineDateAndTime('2026-06-20', '08:30');
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(5);
    expect(dt.getDate()).toBe(20);
    expect(dt.getHours()).toBe(8);
    expect(dt.getMinutes()).toBe(30);
  });
});

describe('overnight occurrence windows (MED-BUG-01)', () => {
  it('MED-BUG-01: a 22:00–06:00 occurrence ends at 06:00 the next day', () => {
    const { startAt, endAt } = resolveOccurrenceWindow(
      '2026-06-20',
      '22:00',
      '06:00',
    );
    expect(startAt.getDate()).toBe(20);
    expect(startAt.getHours()).toBe(22);
    expect(endAt.getDate()).toBe(21);
    expect(endAt.getHours()).toBe(6);
    expect(endAt.getTime() - startAt.getTime()).toBe(8 * 60 * 60 * 1000);
  });

  it('keeps a same-day window on the same day', () => {
    const { startAt, endAt } = resolveOccurrenceWindow(
      '2026-06-20',
      '08:00',
      '16:00',
    );
    expect(endAt.getDate()).toBe(20);
    expect(endAt.getTime() - startAt.getTime()).toBe(8 * 60 * 60 * 1000);
  });

  it('detects overnight windows', () => {
    expect(isOvernightTimeWindow('22:00', '06:00')).toBe(true);
    expect(isOvernightTimeWindow('08:00', '16:00')).toBe(false);
  });
});
