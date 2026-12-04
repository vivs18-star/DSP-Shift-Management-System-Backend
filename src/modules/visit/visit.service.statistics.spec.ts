import { SHIFT_STATUS } from '@common/constants';
import {
  COMPLETED_VISIT_STATUSES,
  VISIT_SERVICE_DATE_SQL,
  VISIT_STATS_BREAK_SECONDS_SQL,
  VisitService,
} from './visit.service';

type StatsHarness = {
  getUserVisitStatistics: VisitService['getUserVisitStatistics'];
  getOrgVisitStatistics: VisitService['getOrgVisitStatistics'];
  getDateRanges: jest.Mock;
  visitRepository: { createQueryBuilder: jest.Mock };
};

/** Records every andWhere() of every cloned query so the test can inspect them. */
function buildService() {
  const queries: Array<Array<[string, Record<string, unknown>?]>> = [];
  const makeChain = () => {
    const calls: Array<[string, Record<string, unknown>?]> = [];
    queries.push(calls);
    const chain = {
      where: jest.fn((sql: string, params?: Record<string, unknown>) => {
        calls.push([sql, params]);
        return chain;
      }),
      andWhere: jest.fn((sql: string, params?: Record<string, unknown>) => {
        calls.push([sql, params]);
        return chain;
      }),
      getCount: jest.fn().mockResolvedValue(0),
    };
    return chain;
  };
  const root = { clone: jest.fn(() => makeChain()) };

  const service = Object.create(VisitService.prototype) as StatsHarness;
  service.visitRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(root),
  };
  service.getDateRanges = jest.fn().mockResolvedValue({
    todayStart: new Date(),
    todayEnd: new Date(),
    weekStart: new Date(),
    weekEnd: new Date(),
    monthStart: new Date(),
    monthEnd: new Date(),
  });
  return { service, queries };
}

function completedQueryStatuses(
  queries: Array<Array<[string, Record<string, unknown>?]>>,
): unknown {
  // The fifth query is "total completed".
  const completed = queries[4];
  const statusClause = completed.find(([sql]) => sql.includes('status'));
  return statusClause?.[1]?.completedStatuses;
}

describe('VisitService.getVisitStatistics (MED-BUG-12)', () => {
  function buildStatsService() {
    const calls: Array<[string, Record<string, unknown>?]> = [];
    const selects: string[][] = [];
    const chain = {
      select: jest.fn((cols: string[]) => {
        selects.push(cols);
        return chain;
      }),
      where: jest.fn((sql: string, params?: Record<string, unknown>) => {
        calls.push([sql, params]);
        return chain;
      }),
      andWhere: jest.fn((sql: string, params?: Record<string, unknown>) => {
        calls.push([sql, params]);
        return chain;
      }),
      getRawOne: jest.fn().mockResolvedValue({
        totalShifts: '2',
        uniqueDsps: '1',
        uniqueClients: '1',
        totalSeconds: '5400',
      }),
    };
    const service = Object.create(VisitService.prototype) as {
      getVisitStatistics: VisitService['getVisitStatistics'];
      visitRepository: { createQueryBuilder: jest.Mock };
    };
    service.visitRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(chain),
    };
    return { service, calls, selects };
  }

  it('filters the date range on the date of service, not createdAt', async () => {
    const { service, calls } = buildStatsService();
    await service.getVisitStatistics('org-1', {
      startDate: '2026-06-01',
      endDate: '2026-06-30',
    } as never);
    const dateClause = calls.find(([sql]) => sql.includes(':startDate'));
    expect(dateClause?.[0]).toContain(VISIT_SERVICE_DATE_SQL);
    expect(calls.some(([sql]) => sql.includes('createdAt'))).toBe(false);
  });

  it('excludes cancelled (auto-cancelled), draft and queued visits', async () => {
    const { service, calls } = buildStatsService();
    await service.getVisitStatistics('org-1', {} as never);
    const statusClause = calls.find(([sql]) => sql.includes('NOT IN'));
    expect(statusClause?.[1]?.statsExcludedStatuses).toEqual(
      expect.arrayContaining([
        SHIFT_STATUS.CANCELLED,
        SHIFT_STATUS.DRAFT,
        SHIFT_STATUS.PENDING_CLOCKIN,
      ]),
    );
    const draftClause = calls.find(([sql]) => sql.includes('visit.draft'));
    expect(draftClause?.[1]).toEqual({ statsDraft: false });
  });

  it('subtracts every break type, not only lunch', async () => {
    const { service, selects } = buildStatsService();
    const result = await service.getVisitStatistics('org-1', {} as never);
    const totalSecondsSql = selects[0].find((c) => c.includes('totalSeconds'));
    expect(totalSecondsSql).toContain(VISIT_STATS_BREAK_SECONDS_SQL);
    expect(totalSecondsSql).not.toContain("'LUNCH'");
    expect(result.data).toEqual(
      expect.objectContaining({ totalShifts: 2, totalHours: '1h 30m' }),
    );
  });
});

describe('VisitService visit statistics — total completed (LOW-BUG-01)', () => {
  it('counts COMPLETED and APPROVED', () => {
    expect(COMPLETED_VISIT_STATUSES).toEqual(
      expect.arrayContaining([SHIFT_STATUS.COMPLETED, SHIFT_STATUS.APPROVED]),
    );
  });

  it('includes approved visits in the user total', async () => {
    const { service, queries } = buildService();
    await service.getUserVisitStatistics('user-1', 'UTC');
    expect(completedQueryStatuses(queries)).toEqual(
      expect.arrayContaining([SHIFT_STATUS.COMPLETED, SHIFT_STATUS.APPROVED]),
    );
  });

  it('includes approved visits in the org total', async () => {
    const { service, queries } = buildService();
    await service.getOrgVisitStatistics('org-1', 'UTC');
    expect(completedQueryStatuses(queries)).toEqual(
      expect.arrayContaining([SHIFT_STATUS.COMPLETED, SHIFT_STATUS.APPROVED]),
    );
  });
});
