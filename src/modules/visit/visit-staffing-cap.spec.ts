import { EntityManager } from 'typeorm';
import { VisitService } from './visit.service';
import { SHIFT_STATUS } from '@common/constants';

type ClockInService = {
  resolveClockInExclusivity: (
    manager: EntityManager,
    clientId: string,
    orgId: string,
    status: 'RUNNING',
  ) => Promise<{ status: string; queuePosition?: number }>;
};

type QueueService = {
  activateNextInQueue: jest.Mock;
  activateQueuedVisits: (clientId: string, orgId: string) => Promise<unknown[]>;
};

describe('queued clock-in promotion', () => {
  it('fills every free slot, moving past visits already taken or not allowed', async () => {
    const service = Object.create(VisitService.prototype) as QueueService;
    service.activateNextInQueue = jest
      .fn()
      .mockResolvedValueOnce({ kind: 'activated', visit: { id: 'q1' } })
      .mockResolvedValueOnce({ kind: 'stale' })
      .mockResolvedValueOnce({ kind: 'skipped', visitId: 'q2' })
      .mockResolvedValueOnce({ kind: 'activated', visit: { id: 'q3' } })
      .mockResolvedValueOnce({ kind: 'done' });

    const activated = await service.activateQueuedVisits('client', 'org');

    expect(activated).toEqual([{ id: 'q1' }, { id: 'q3' }]);
    const skippedArg = service.activateNextInQueue.mock
      .calls[4][2] as Set<string>;
    expect([...skippedArg]).toEqual(['q2']);
  });

  it('stops when the client is full or the queue is empty', async () => {
    const service = Object.create(VisitService.prototype) as QueueService;
    service.activateNextInQueue = jest.fn().mockResolvedValue({ kind: 'done' });
    await expect(
      service.activateQueuedVisits('client', 'org'),
    ).resolves.toEqual([]);
    expect(service.activateNextInQueue).toHaveBeenCalledTimes(1);
  });
});

describe('client clock-in staffing cap', () => {
  it.each([
    [false, false, 0, SHIFT_STATUS.RUNNING],
    [false, false, 1, SHIFT_STATUS.PENDING_CLOCKIN],
    [true, false, 1, SHIFT_STATUS.RUNNING],
    [true, false, 2, SHIFT_STATUS.PENDING_CLOCKIN],
    [true, true, 2, SHIFT_STATUS.RUNNING],
    [true, true, 3, SHIFT_STATUS.PENDING_CLOCKIN],
  ])(
    '2:1=%s 3:1=%s active=%s returns %s',
    async (twoToOne, threeToOne, count, expected) => {
      const query = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        setLock: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'client' }),
        getMany: jest
          .fn()
          .mockResolvedValue(Array.from({ length: count }, () => ({}))),
        getCount: jest.fn().mockResolvedValue(0),
      };
      const manager = {
        createQueryBuilder: jest.fn().mockReturnValue(query),
        findOne: jest.fn().mockResolvedValue({
          allowTwoToOneCare: twoToOne,
          allowThreeToOneCare: threeToOne,
        }),
      };
      const service = Object.create(VisitService.prototype) as ClockInService;
      const result = await service.resolveClockInExclusivity(
        manager as unknown as EntityManager,
        'client',
        'org',
        SHIFT_STATUS.RUNNING,
      );
      expect(result.status).toBe(expected);
      if (expected === SHIFT_STATUS.PENDING_CLOCKIN)
        expect(result.queuePosition).toBe(1);
    },
  );
});
