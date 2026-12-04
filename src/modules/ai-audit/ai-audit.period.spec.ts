import { AiAuditPeriodType } from './ai-audit.constants';
import {
  formatAuditDate,
  parseAuditDate,
  periodContaining,
  precedingPeriod,
  previousCompletedPeriod,
} from './ai-audit.period';

const fmt = (p: { start: Date; end: Date }) => [
  formatAuditDate(p.start),
  formatAuditDate(p.end),
];

describe('ai audit periods', () => {
  it('weekly covers the previous Monday to Sunday', () => {
    // Monday 2026-03-09 06:00 local, when the weekly cron fires.
    const period = previousCompletedPeriod(
      AiAuditPeriodType.WEEKLY,
      new Date(2026, 2, 9, 6, 0),
    );
    expect(fmt(period)).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('weekly from mid-week still picks the last full week', () => {
    const period = previousCompletedPeriod(
      AiAuditPeriodType.WEEKLY,
      new Date(2026, 2, 12, 15, 30), // Thursday
    );
    expect(fmt(period)).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('weekly from a Sunday picks the week before the current one', () => {
    const period = previousCompletedPeriod(
      AiAuditPeriodType.WEEKLY,
      new Date(2026, 2, 15, 23, 0), // Sunday
    );
    expect(fmt(period)).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('monthly covers the previous calendar month, across years', () => {
    const period = previousCompletedPeriod(
      AiAuditPeriodType.MONTHLY,
      new Date(2026, 0, 1, 6, 0),
    );
    expect(fmt(period)).toEqual(['2025-12-01', '2026-01-01']);
  });

  it('preceding period chains back by one period', () => {
    const period = periodContaining(
      AiAuditPeriodType.MONTHLY,
      new Date(2026, 2, 15),
    );
    expect(fmt(precedingPeriod(period))).toEqual(['2026-02-01', '2026-03-01']);

    const week = periodContaining(
      AiAuditPeriodType.WEEKLY,
      new Date(2026, 2, 11),
    );
    expect(fmt(week)).toEqual(['2026-03-09', '2026-03-16']);
    expect(fmt(precedingPeriod(week))).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('parses YYYY-MM-DD as a local date and rejects anything else', () => {
    const date = parseAuditDate('2026-03-05');
    expect(date && formatAuditDate(date)).toBe('2026-03-05');
    expect(parseAuditDate('03/05/2026')).toBeNull();
  });
});
