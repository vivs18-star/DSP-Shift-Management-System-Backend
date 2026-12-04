import { NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';
import { Visit } from './entities/visit.entity';
import { SyncRejectionKind } from './entities/sync-rejection.entity';
import { CLIENT_VISIT_ID_UNIQUE_INDEX } from './visit-bulk-sync.util';
import type { CreateVisitDto } from './dto/create-visit.dto';
import type { AuthTokenPayload } from '@common/types';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT_ID = '33333333-3333-4333-8333-333333333333';
const CVID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CVID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CVID_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

type Mocked = Record<string, jest.Mock>;

/** Private surface exercised by these tests. */
type BulkSyncInternals = {
  upsertManyVisits: VisitService['upsertManyVisits'];
  upsertOneSyncedVisit: (...args: unknown[]) => Promise<{
    visit: Visit;
    persisted: boolean;
    deduplicated: boolean;
    // Optional so the existing fixtures below, which predate it, still compile.
    previousStatus?: string | null;
  }>;
  replaceSyncedShiftLogs: jest.Mock;
  runBulkVisitSideEffects: jest.Mock;
  orgRepository: Mocked;
  visitRepository: Mocked;
  syncRejectionRepository: Mocked;
  activityLogger: Mocked;
  dataSource: Mocked;
  logger: Mocked;
};

const user = { id: DSP_ID, org_id: ORG_ID } as unknown as AuthTokenPayload;

function row(overrides: Partial<CreateVisitDto> = {}): CreateVisitDto {
  return {
    orgName: 'Org',
    clientId: CLIENT_ID,
    status: SHIFT_STATUS.COMPLETED,
    ...overrides,
  } as CreateVisitDto;
}

function savedVisit(id: string, clientVisitId: string | null): Visit {
  return {
    id,
    clientVisitId,
    status: SHIFT_STATUS.COMPLETED,
    queuePosition: null,
  } as unknown as Visit;
}

function buildService(): BulkSyncInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as BulkSyncInternals;
  service.orgRepository = {
    findOne: jest.fn().mockResolvedValue({ id: ORG_ID }),
  };
  service.visitRepository = { findOne: jest.fn() };
  service.syncRejectionRepository = {
    create: jest.fn((entry: unknown) => entry),
    save: jest.fn().mockResolvedValue(undefined),
  };
  service.activityLogger = {
    success: jest.fn().mockResolvedValue(undefined),
    failure: jest.fn().mockResolvedValue(undefined),
  };
  service.dataSource = {
    transaction: jest.fn((cb: (manager: unknown) => unknown) => cb({})),
  };
  service.logger = { warn: jest.fn(), error: jest.fn() };
  service.replaceSyncedShiftLogs = jest.fn().mockResolvedValue(undefined);
  service.runBulkVisitSideEffects = jest
    .fn()
    .mockResolvedValue(new Map<string, string>());
  return service;
}

describe('VisitService.upsertManyVisits (offline bulk sync)', () => {
  it('saves good rows even when another row in the batch is rejected', async () => {
    const service = buildService();
    service.upsertOneSyncedVisit = jest
      .fn()
      .mockResolvedValueOnce({
        visit: savedVisit('v1', CVID_A),
        persisted: true,
        deduplicated: false,
      })
      .mockRejectedValueOnce(new NotFoundException('Client "x" not found'))
      .mockRejectedValueOnce(new Error('connection reset'));

    const results = await service.upsertManyVisits(
      [
        row({ clientVisitId: CVID_A, tempId: 1 }),
        row({ clientVisitId: CVID_B, tempId: 2 }),
        row({ clientVisitId: CVID_C, tempId: 3 }),
      ],
      user,
    );

    expect(results.map((r) => r.outcome)).toEqual([
      'saved',
      'rejected',
      'failed',
    ]);
    expect(results[0]).toMatchObject({
      id: 'v1',
      tempId: 1,
      clientVisitId: CVID_A,
    });
    expect(results[1]).toMatchObject({
      id: null,
      tempId: 2,
      clientVisitId: CVID_B,
      httpStatus: 404,
      reason: 'Client "x" not found',
    });
    expect(results[2].reason).not.toContain('connection reset');

    expect(service.dataSource.transaction).toHaveBeenCalledTimes(3);
    expect(service.runBulkVisitSideEffects).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          visit: expect.objectContaining({ id: 'v1' }),
        }),
      ],
      ORG_ID,
    );

    const recorded = service.syncRejectionRepository.save.mock.calls.map(
      ([entry]) => entry as { kind: string; clientVisitId: string },
    );
    expect(recorded).toEqual([
      expect.objectContaining({
        kind: SyncRejectionKind.REJECTED,
        clientVisitId: CVID_B,
        orgId: ORG_ID,
        dspId: DSP_ID,
        clientId: CLIENT_ID,
        tempId: 2,
      }),
      expect.objectContaining({
        kind: SyncRejectionKind.ERROR,
        clientVisitId: CVID_C,
      }),
    ]);
    expect(service.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('"event":"visit_sync_rejected"'),
    );
    expect(service.activityLogger.failure).toHaveBeenCalledTimes(1);
    expect(service.activityLogger.success).not.toHaveBeenCalled();
  });

  it('returns the existing visit when a concurrent upload won the unique index race', async () => {
    const service = buildService();
    const driverError = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: CLIENT_VISIT_ID_UNIQUE_INDEX,
    });
    service.upsertOneSyncedVisit = jest
      .fn()
      .mockRejectedValue(new QueryFailedError('INSERT', [], driverError));
    service.visitRepository.findOne.mockResolvedValue(
      savedVisit('existing', CVID_A),
    );

    const [result] = await service.upsertManyVisits(
      [row({ clientVisitId: CVID_A })],
      user,
    );

    expect(result).toMatchObject({
      outcome: 'saved',
      id: 'existing',
      deduplicated: true,
    });
    expect(service.visitRepository.findOne).toHaveBeenCalledWith({
      where: { dspId: DSP_ID, clientVisitId: CVID_A },
      withDeleted: true,
    });
    expect(service.syncRejectionRepository.save).not.toHaveBeenCalled();
    expect(service.activityLogger.success).toHaveBeenCalledTimes(1);
  });

  it('marks the row failed (retryable) when shift logs fail after the visit commit', async () => {
    const service = buildService();
    service.upsertOneSyncedVisit = jest.fn().mockResolvedValue({
      visit: savedVisit('v1', CVID_A),
      persisted: true,
      deduplicated: false,
    });
    service.replaceSyncedShiftLogs.mockRejectedValue(new Error('log write'));

    const [result] = await service.upsertManyVisits(
      [row({ clientVisitId: CVID_A })],
      user,
    );

    expect(result.outcome).toBe('failed');
    expect(service.runBulkVisitSideEffects).toHaveBeenCalledWith([], ORG_ID);
  });

  it('does not fail the response when the activity log write fails', async () => {
    const service = buildService();
    service.upsertOneSyncedVisit = jest.fn().mockResolvedValue({
      visit: savedVisit('v1', null),
      persisted: true,
      deduplicated: false,
    });
    service.activityLogger.success.mockRejectedValue(new Error('audit down'));

    const results = await service.upsertManyVisits([row()], user);

    expect(results[0].outcome).toBe('saved');
    expect(service.logger.error).toHaveBeenCalled();
  });

  it('returns an empty list for an empty batch and 404s on unknown org', async () => {
    const service = buildService();
    await expect(service.upsertManyVisits([], user)).resolves.toEqual([]);

    service.orgRepository.findOne.mockResolvedValue(null);
    await expect(
      service.upsertManyVisits([row()], user),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('VisitService.upsertOneSyncedVisit (client visit id dedupe)', () => {
  function buildManager(prior: Partial<Visit> | null): Mocked {
    return {
      findOne: jest
        .fn()
        .mockResolvedValueOnce({ id: CLIENT_ID })
        .mockResolvedValueOnce(prior),
      create: jest.fn((_entity: unknown, data: unknown) => data),
      save: jest.fn((_entity: unknown, data: unknown) =>
        Promise.resolve({ id: 'new-id', ...(data as object) }),
      ),
    };
  }

  const draftRow = () =>
    row({
      status: SHIFT_STATUS.DRAFT as CreateVisitDto['status'],
      clientVisitId: CVID_A,
    });

  it('updates the visit already saved under the same client visit id', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.DRAFT,
    });

    const result = await VisitService.prototype['upsertOneSyncedVisit'].call(
      service,
      manager,
      draftRow(),
      { id: ORG_ID },
      DSP_ID,
      CVID_A,
    );

    expect(manager.findOne).toHaveBeenNthCalledWith(2, Visit, {
      where: { dspId: DSP_ID, clientVisitId: CVID_A },
      withDeleted: true,
    });
    expect(manager.create).toHaveBeenCalledWith(
      Visit,
      expect.objectContaining({ id: 'server-id', clientVisitId: CVID_A }),
    );
    expect(result).toMatchObject({ persisted: true, deduplicated: true });
  });

  it('creates a new visit carrying the client visit id when none exists', async () => {
    const service = buildService();
    const manager = buildManager(null);

    const result = await VisitService.prototype['upsertOneSyncedVisit'].call(
      service,
      manager,
      draftRow(),
      { id: ORG_ID },
      DSP_ID,
      CVID_A,
    );

    const created = manager.create.mock.calls[0][1] as Record<string, unknown>;
    expect(created.id).toBeUndefined();
    expect(created.clientVisitId).toBe(CVID_A);
    expect(result).toMatchObject({ persisted: true, deduplicated: false });
  });

  it('does not resurrect a soft-deleted visit', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'deleted-id',
      clientVisitId: CVID_A,
      deletedAt: new Date(),
    });

    const result = await VisitService.prototype['upsertOneSyncedVisit'].call(
      service,
      manager,
      draftRow(),
      { id: ORG_ID },
      DSP_ID,
      CVID_A,
    );

    expect(manager.save).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      persisted: false,
      deduplicated: true,
      visit: expect.objectContaining({ id: 'deleted-id' }),
    });
  });

  const upsertOne = (service: BulkSyncInternals, manager: Mocked) =>
    VisitService.prototype['upsertOneSyncedVisit'].call(
      service,
      manager,
      draftRow(),
      { id: ORG_ID },
      DSP_ID,
      CVID_A,
    ) as Promise<unknown>;

  it('rejects an edit to a shift already approved for billing', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.APPROVED,
    });

    await expect(upsertOne(service, manager)).rejects.toThrow(
      /approved for billing/i,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects an edit to a completed shift past the org lock window', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.COMPLETED,
      submittedAt: new Date('2020-01-01T00:00:00Z'),
    });

    await expect(
      VisitService.prototype['upsertOneSyncedVisit'].call(
        service,
        manager,
        draftRow(),
        {
          id: ORG_ID,
          completedShiftsLockValue: 1,
          completedShiftsLockUnit: 'DAYS',
        },
        DSP_ID,
        CVID_A,
      ),
    ).rejects.toThrow(/locked/i);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('accepts a retry of the same completed shift after the lock window', async () => {
    const service = buildService();
    const startedAt = new Date('2020-01-01T08:00:00Z');
    const endedAt = new Date('2020-01-01T12:00:00Z');
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.COMPLETED,
      submittedAt: new Date('2020-01-01T12:00:00Z'),
      startedAt,
      endedAt,
    });

    await expect(
      VisitService.prototype['upsertOneSyncedVisit'].call(
        service,
        manager,
        row({
          status: SHIFT_STATUS.COMPLETED as CreateVisitDto['status'],
          clientVisitId: CVID_A,
          startedAt,
          endedAt,
          notes: 'Completed shift notes',
        }),
        {
          id: ORG_ID,
          completedShiftsLockValue: 1,
          completedShiftsLockUnit: 'DAYS',
        },
        DSP_ID,
        CVID_A,
      ),
    ).resolves.toMatchObject({ persisted: false, deduplicated: true });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('allows an edit to a completed shift still inside the lock window', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.COMPLETED,
      submittedAt: new Date(),
    });

    await expect(
      VisitService.prototype['upsertOneSyncedVisit'].call(
        service,
        manager,
        draftRow(),
        {
          id: ORG_ID,
          completedShiftsLockValue: 30,
          completedShiftsLockUnit: 'DAYS',
        },
        DSP_ID,
        CVID_A,
      ),
    ).resolves.toMatchObject({ persisted: true });
  });

  it('reports the status the visit held before the upsert', async () => {
    const service = buildService();
    const manager = buildManager({
      id: 'server-id',
      clientVisitId: CVID_A,
      status: SHIFT_STATUS.RUNNING,
    });

    // Drives the completion block: without it a re-upload of an already
    // COMPLETED shift would re-activate the queue and re-notify the DSP.
    await expect(upsertOne(service, manager)).resolves.toMatchObject({
      previousStatus: SHIFT_STATUS.RUNNING,
    });
  });

  it('reports a null previous status for a brand-new visit', async () => {
    const service = buildService();

    await expect(upsertOne(service, buildManager(null))).resolves.toMatchObject(
      { previousStatus: null },
    );
  });
});
