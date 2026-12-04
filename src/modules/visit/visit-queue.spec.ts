import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';
import { Visit } from './entities/visit.entity';

const VISIT_ID = '11111111-2222-4333-8444-555555555555';
const ORG_ID = 'org-1';
const CLIENT_ID = 'client-1';

type QueueInternals = {
  leaveQueue: (
    visitId: string,
    actor: { id?: string; org_id?: string; role?: string },
  ) => Promise<{ data: { id: string; status: string }; message: string }>;
  renumberClientQueue: (
    manager: EntityManager,
    clientId: string,
  ) => Promise<Visit[]>;
  visitRepository: { findOne: jest.Mock };
  dataSource: { transaction: jest.Mock };
  notificationService: { saveAndEmitBulkNotifications: jest.Mock };
};

function makeManager(options: {
  stillQueued: Partial<Visit> | null;
  remaining: Partial<Visit>[];
}) {
  const query = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue({ id: CLIENT_ID }),
    getMany: jest.fn().mockResolvedValue(options.remaining),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  return {
    query,
    manager: {
      createQueryBuilder: jest.fn().mockReturnValue(query),
      findOne: jest.fn().mockResolvedValue(options.stillQueued),
      softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    },
  };
}

function buildService(
  visit: Partial<Visit> | null,
  manager: ReturnType<typeof makeManager>['manager'],
): QueueInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as QueueInternals;
  service.visitRepository = { findOne: jest.fn().mockResolvedValue(visit) };
  service.dataSource = {
    transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)),
  };
  service.notificationService = {
    saveAndEmitBulkNotifications: jest.fn().mockResolvedValue(undefined),
  };
  return service;
}

const queuedVisit: Partial<Visit> = {
  id: VISIT_ID,
  orgId: ORG_ID,
  clientId: CLIENT_ID,
  dspId: 'dsp-3',
  status: SHIFT_STATUS.PENDING_CLOCKIN,
  queuePosition: 1,
};

describe('VisitService.leaveQueue', () => {
  it('cancels the pending clock-in, soft-deletes it and moves the queue up', async () => {
    const { manager, query } = makeManager({
      stillQueued: queuedVisit,
      remaining: [{ id: 'q2', dspId: 'dsp-4', queuePosition: 2 }],
    });
    const service = buildService(queuedVisit, manager);

    const result = await service.leaveQueue(VISIT_ID, {
      id: 'dsp-3',
      org_id: ORG_ID,
      role: Roles.DSP,
    });

    expect(result.data).toEqual({
      id: VISIT_ID,
      status: SHIFT_STATUS.CANCELLED,
    });
    expect(query.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: SHIFT_STATUS.CANCELLED }),
    );
    expect(query.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(manager.softDelete).toHaveBeenCalledWith(Visit, VISIT_ID);
    // The DSP who was #2 is now #1.
    expect(manager.update).toHaveBeenCalledWith(Visit, 'q2', {
      queuePosition: 1,
    });
    expect(
      service.notificationService.saveAndEmitBulkNotifications,
    ).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 'dsp-4',
        message: 'Your position for this client is now #1',
      }),
    ]);
  });

  it('refuses when the shift is no longer waiting (already promoted)', async () => {
    const { manager } = makeManager({ stillQueued: null, remaining: [] });
    const service = buildService(queuedVisit, manager);

    await expect(
      service.leaveQueue(VISIT_ID, {
        id: 'dsp-3',
        org_id: ORG_ID,
        role: Roles.DSP,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.softDelete).not.toHaveBeenCalled();
  });

  it("does not let a DSP leave someone else's queue place", async () => {
    const { manager } = makeManager({
      stillQueued: queuedVisit,
      remaining: [],
    });
    const service = buildService(queuedVisit, manager);

    await expect(
      service.leaveQueue(VISIT_ID, {
        id: 'other-dsp',
        org_id: ORG_ID,
        role: Roles.DSP,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects a shift from another organization', async () => {
    const { manager } = makeManager({
      stillQueued: queuedVisit,
      remaining: [],
    });
    const service = buildService(queuedVisit, manager);

    await expect(
      service.leaveQueue(VISIT_ID, {
        id: 'admin',
        org_id: 'other-org',
        role: Roles.ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('VisitService.renumberClientQueue', () => {
  it('numbers the waiting DSPs 1..n in first-come order, fixing gaps', async () => {
    const { manager, query } = makeManager({
      stillQueued: null,
      remaining: [
        { id: 'a', queuePosition: 3 },
        { id: 'b', queuePosition: 2 },
        { id: 'c', queuePosition: 1 },
      ],
    });
    const service = Object.create(
      VisitService.prototype,
    ) as unknown as QueueInternals;

    const queue = await service.renumberClientQueue(
      manager as unknown as EntityManager,
      CLIENT_ID,
    );

    expect(query.orderBy).toHaveBeenCalledWith('visit.startedAt', 'ASC');
    expect(query.addOrderBy).toHaveBeenCalledWith('visit.createdAt', 'ASC');
    expect(queue.map((v) => v.queuePosition)).toEqual([1, 2, 3]);
    // 'b' already held #2, so only 'a' and 'c' are written.
    expect(manager.update).toHaveBeenCalledTimes(2);
    expect(manager.update).toHaveBeenCalledWith(Visit, 'a', {
      queuePosition: 1,
    });
    expect(manager.update).toHaveBeenCalledWith(Visit, 'c', {
      queuePosition: 3,
    });
  });
});
