import { VisitService } from './visit.service';
import type { VisitBreakInterval } from './entities/visit-break-interval.entity';

const VISIT_ID = 'visit-1';

type Mocked = Record<string, jest.Mock>;

/** Private surface exercised by these tests. */
type CompletionGuardInternals = {
  projectBreakIntervals: (
    visitId: string,
    incomingShiftLogs: unknown[],
    requireClosedIntervals: boolean,
    endedAt?: Date | string | null,
  ) => Promise<VisitBreakInterval[]>;
  visitTrackingLogRepository: Mocked;
  visitBreakIntervalRepository: Mocked;
};

function buildService(): CompletionGuardInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as CompletionGuardInternals;
  service.visitTrackingLogRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  service.visitBreakIntervalRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  return service;
}

const lunch = (start: string, end: string) => [
  { status: 'LUNCH_START', timestamp: new Date(start) },
  { status: 'LUNCH_END', timestamp: new Date(end) },
];

describe('VisitService.projectBreakIntervals', () => {
  it('derives intervals from incoming shift logs without writing anything', async () => {
    const service = buildService();

    const intervals = await service.projectBreakIntervals(
      VISIT_ID,
      lunch('2026-06-12T12:00:00Z', '2026-06-12T12:30:00Z'),
      true,
    );

    expect(intervals).toHaveLength(1);
    // The stored logs are irrelevant when the request carries its own, because
    // the post-persist path replaces them wholesale.
    expect(service.visitTrackingLogRepository.find).not.toHaveBeenCalled();
    expect(service.visitBreakIntervalRepository.find).not.toHaveBeenCalled();
  });

  it('rebuilds from stored tracking logs when the request carries none', async () => {
    const service = buildService();
    service.visitTrackingLogRepository.find.mockResolvedValue(
      lunch('2026-06-12T12:00:00Z', '2026-06-12T12:30:00Z'),
    );

    const intervals = await service.projectBreakIntervals(VISIT_ID, [], true);

    expect(intervals).toHaveLength(1);
    expect(service.visitBreakIntervalRepository.find).not.toHaveBeenCalled();
  });

  it('falls back to saved intervals when there are no logs at all', async () => {
    const service = buildService();
    const saved = [{ id: 'bi-1' }] as unknown as VisitBreakInterval[];
    service.visitBreakIntervalRepository.find.mockResolvedValue(saved);

    const intervals = await service.projectBreakIntervals(VISIT_ID, [], true);

    // syncBreakIntervalsFromVisitLogs returns early with no logs, leaving the
    // saved intervals in place, so the projection must do the same.
    expect(intervals).toBe(saved);
  });

  it('propagates the unclosed-interval error the completion path would raise', async () => {
    const service = buildService();

    await expect(
      service.projectBreakIntervals(
        VISIT_ID,
        [
          {
            status: 'LUNCH_START',
            timestamp: new Date('2026-06-12T12:00:00Z'),
          },
        ],
        true,
      ),
    ).rejects.toThrow();
  });

  it('reads tracking logs in timestamp order', async () => {
    const service = buildService();

    await service.projectBreakIntervals(VISIT_ID, [], true);

    expect(service.visitTrackingLogRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { shiftId: VISIT_ID },
        order: { timestamp: 'ASC' },
      }),
    );
  });
});
