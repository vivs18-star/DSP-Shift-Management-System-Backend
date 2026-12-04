import { mergeTimeRanges, toBreakRanges } from './interval-overlap.util';

describe('interval-overlap.util', () => {
  it('merges overlapping Admin and lunch ranges', () => {
    expect(
      mergeTimeRanges([
        { start: 100, end: 200 },
        { start: 150, end: 250 },
      ]),
    ).toEqual([{ start: 100, end: 250 }]);
  });

  it('merges overlapping break intervals used for eXPRES and hours', () => {
    expect(
      toBreakRanges([
        {
          startedAt: '2026-08-27T09:00:00.000Z',
          endedAt: '2026-08-27T09:30:00.000Z',
        },
        {
          startedAt: '2026-08-27T09:10:00.000Z',
          endedAt: '2026-08-27T09:20:00.000Z',
        },
      ]),
    ).toEqual([
      {
        start: new Date('2026-08-27T09:00:00.000Z').getTime(),
        end: new Date('2026-08-27T09:30:00.000Z').getTime(),
      },
    ]);
  });
});
