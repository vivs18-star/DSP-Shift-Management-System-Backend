import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';
import {
  DSP_VISIT_LIST_DEFAULT_LIMIT,
  MODIFIED_VISITS_PAGE_LIMIT,
} from './visit-history-page.util';

type Harness = {
  getAllVisits: VisitService['getAllVisits'];
  getClientVisitHistory: VisitService['getClientVisitHistory'];
  getModifiedVisitsPage: VisitService['getModifiedVisitsPage'];
  visitRepository: Record<string, jest.Mock | object>;
  visitBreakIntervalRepository: { find: jest.Mock };
  visitTrackingLogRepository: { find: jest.Mock };
  mediaUpload: { resolveDisplayUrls: jest.Mock };
};

function buildQueryChain(rows: unknown[], total = rows.length) {
  const joins: string[] = [];
  const chain = {
    select: jest.fn(() => chain),
    addSelect: jest.fn(() => chain),
    leftJoin: jest.fn((relation: string) => {
      joins.push(relation);
      return chain;
    }),
    leftJoinAndSelect: jest.fn((relation: string) => {
      joins.push(relation);
      return chain;
    }),
    where: jest.fn(() => chain),
    andWhere: jest.fn(() => chain),
    orderBy: jest.fn(() => chain),
    addOrderBy: jest.fn(() => chain),
    skip: jest.fn(() => chain),
    take: jest.fn(() => chain),
    getManyAndCount: jest.fn().mockResolvedValue([rows, total]),
    getMany: jest.fn().mockResolvedValue(rows),
  };
  return { chain, joins };
}

function buildService(chain: object) {
  const service = Object.create(VisitService.prototype) as Harness;
  service.visitRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(chain),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
    metadata: {
      findColumnWithPropertyName: (name: string) =>
        name === 'notAColumn' ? undefined : {},
    },
  };
  service.visitBreakIntervalRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  service.visitTrackingLogRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  service.mediaUpload = { resolveDisplayUrls: jest.fn() };
  return service;
}

describe('DSP history endpoints are paged (MED-BUG-13)', () => {
  it('getAllVisits takes one page instead of every visit, without joining logs', async () => {
    const rows = [
      { id: 'v-running', status: SHIFT_STATUS.RUNNING },
      { id: 'v-done', status: SHIFT_STATUS.COMPLETED },
    ];
    const { chain, joins } = buildQueryChain(rows, 900);
    const service = buildService(chain);

    const result = await service.getAllVisits('dsp-1', ['notAColumn']);

    expect(chain.take).toHaveBeenCalledWith(DSP_VISIT_LIST_DEFAULT_LIMIT);
    expect(joins).not.toContain('visit.shiftLogHistory');
    expect(joins).not.toContain('visit.breakIntervals');
    expect(chain.select).toHaveBeenCalledWith(
      expect.not.arrayContaining(['visit.notAColumn']),
    );
    // Tracking logs only for the running visit.
    expect(service.visitTrackingLogRepository.find).toHaveBeenCalledTimes(1);
    const logQuery = service.visitTrackingLogRepository.find.mock
      .calls[0][0] as { where: { shiftId: { value: string[] } } };
    expect(logQuery.where.shiftId.value).toEqual(['v-running']);
    expect(result.data).toEqual(
      expect.objectContaining({ total: 900, hasMore: true, page: 1 }),
    );
  });

  it('getClientVisitHistory pages with skip/take', async () => {
    const { chain } = buildQueryChain([]);
    const service = buildService(chain);

    const result = await service.getClientVisitHistory(
      'client-1',
      { id: 'admin-1', role: 'admin' } as never,
      undefined,
      { page: '2', limit: '20' },
    );

    const findAndCount = service.visitRepository.findAndCount as jest.Mock;
    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    const options = findAndCount.mock.calls[0][0] as {
      relations: Record<string, boolean>;
    };
    expect(options.relations.breakIntervals).toBeUndefined();
    expect(result.data).toEqual(
      expect.objectContaining({ page: 2, limit: 20, hasMore: false }),
    );
  });

  it('getModifiedVisitsPage is capped and reports hasMore', async () => {
    const rows = Array.from(
      { length: MODIFIED_VISITS_PAGE_LIMIT + 1 },
      (_, i) => ({
        id: `v-${i}`,
        status: SHIFT_STATUS.COMPLETED,
        updatedAt: new Date(1_700_000_000_000 + i * 1000),
      }),
    );
    const { chain, joins } = buildQueryChain(rows);
    const service = buildService(chain);

    const page = await service.getModifiedVisitsPage('dsp-1', new Date(0));

    expect(chain.take).toHaveBeenCalledWith(MODIFIED_VISITS_PAGE_LIMIT + 1);
    expect(chain.orderBy).toHaveBeenCalledWith('visit.updatedAt', 'ASC');
    expect(joins).not.toContain('visit.shiftLogHistory');
    expect(page.hasMore).toBe(true);
    expect(page.visits).toHaveLength(MODIFIED_VISITS_PAGE_LIMIT);
    expect(service.visitTrackingLogRepository.find).not.toHaveBeenCalled();
  });
});
