/**
 * RG-MOB-11 acceptance: queued offline actions are stored encrypted, applied
 * once, retried while failed, surfaced (never overwritten) on conflict,
 * audited, and kept unofficial until EVV / payer compliance is confirmed.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import { FormSubmissionStatus } from '@modules/form-submission/entities/form-submission.entity';
import {
  OfflineSyncAction,
  OfflineSyncActionType,
  OfflineSyncComplianceStatus,
  OfflineSyncResolution,
  OfflineSyncStatus,
} from './entities/offline-sync-action.entity';
import {
  OfflineSyncActionEvent,
  OfflineSyncEventType,
} from './entities/offline-sync-action-event.entity';
import type { SubmitOfflineActionDto } from './dto/offline-sync.dto';
import type { OfflineSyncItemDto } from './dto/offline-sync-batch.dto';
import { decryptOfflineSyncPayload } from './offline-sync-crypto.util';
import {
  OfflineSyncConflictError,
  OfflineSyncNotReadyError,
} from './offline-sync-rules.util';
import { OfflineSyncService } from './offline-sync.service';
import {
  OFFLINE_BUNDLE_SCHEMA_VERSION,
  OFFLINE_UNAVAILABLE_FEATURES,
  OfflineBundle,
} from './offline-sync.types';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const DSP = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const ADMIN = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const CLIENT = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const VISIT = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const ACTION_1 = '11111111-1111-4111-8111-111111111111';
const ACTION_2 = '22222222-2222-4222-8222-222222222222';

const NOW = new Date('2026-11-14T12:00:00.000Z');

const dsp: AuthTokenPayload = { id: DSP, org_id: ORG, role: Roles.DSP };
const admin: AuthTokenPayload = { id: ADMIN, org_id: ORG, role: Roles.ADMIN };

type Where = Record<string, unknown>;

function matches(row: object, where: Where = {}): boolean {
  return Object.entries(where).every(
    ([key, value]) => (row as Record<string, unknown>)[key] === value,
  );
}

function setup() {
  const rows: OfflineSyncAction[] = [];
  const events: OfflineSyncActionEvent[] = [];
  let seq = 0;

  const findRow = (where: Where) => {
    const row = rows.find((r) => matches(r, where));
    return row ? ({ ...row } as OfflineSyncAction) : null;
  };
  const updateRow = (id: string, patch: Partial<OfflineSyncAction>) => {
    const row = rows.find((r) => r.id === id);
    if (row) Object.assign(row, patch);
  };
  const saveEvent = (entry: Partial<OfflineSyncActionEvent>) => {
    const saved = {
      ...entry,
      id: `event-${++seq}`,
      createdAt: new Date(NOW.getTime() + seq),
    } as OfflineSyncActionEvent;
    events.push(saved);
    return saved;
  };

  const actionRepo = {
    findOne: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(findRow(where)),
    ),
    create: jest.fn((entity: Partial<OfflineSyncAction>) => ({ ...entity })),
    save: jest.fn((entity: Partial<OfflineSyncAction>) => {
      const saved = {
        ...entity,
        id: entity.id ?? `row-${++seq}`,
      } as OfflineSyncAction;
      rows.push(saved);
      return Promise.resolve({ ...saved });
    }),
    update: jest.fn((id: string, patch: Partial<OfflineSyncAction>) => {
      updateRow(id, patch);
      return Promise.resolve({ affected: 1 });
    }),
    findAndCount: jest.fn(({ where }: { where: Where }) => {
      const found = rows.filter((r) => matches(r, where));
      return Promise.resolve([found.map((r) => ({ ...r })), found.length]);
    }),
    count: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.filter((r) => matches(r, where)).length),
    ),
  };

  const eventRepo = {
    create: jest.fn((entry: Partial<OfflineSyncActionEvent>) => ({ ...entry })),
    save: jest.fn((entry: Partial<OfflineSyncActionEvent>) =>
      Promise.resolve(saveEvent(entry)),
    ),
    find: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(events.filter((e) => matches(e, where))),
    ),
  };

  const manager = {
    findOne: jest.fn((_entity: unknown, { where }: { where: Where }) =>
      Promise.resolve(findRow(where)),
    ),
    update: jest.fn(
      (_entity: unknown, id: string, patch: Partial<OfflineSyncAction>) => {
        updateRow(id, patch);
        return Promise.resolve({ affected: 1 });
      },
    ),
    create: jest.fn(
      (_entity: unknown, entry: Partial<OfflineSyncActionEvent>) => ({
        ...entry,
      }),
    ),
    save: jest.fn((_entity: unknown, entry: Partial<OfflineSyncActionEvent>) =>
      Promise.resolve(saveEvent(entry)),
    ),
  };

  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => Promise<unknown>) =>
      work(manager),
    ),
  };

  const applier = {
    apply: jest.fn(() =>
      Promise.resolve({
        visitId: VISIT,
        resultEntityId: VISIT,
        alreadyApplied: false,
      }),
    ),
  };

  const logger = { error: jest.fn(), log: jest.fn(), warn: jest.fn() };

  const service = new OfflineSyncService(
    actionRepo as never,
    eventRepo as never,
    dataSource as never,
    applier as never,
    logger as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  const eventsFor = (actionId: string) =>
    events.filter((e) => e.actionId === actionId).map((e) => e.event);

  return { service, rows, events, applier, eventsFor };
}

const clockIn = (
  overrides: Partial<SubmitOfflineActionDto> = {},
): SubmitOfflineActionDto => ({
  actionId: ACTION_1,
  actionType: OfflineSyncActionType.CLOCK_IN,
  clientRecordedAt: '2026-11-14T11:00:00.000Z',
  payload: { clientId: CLIENT, occurredAt: '2026-11-14T11:00:00.000Z' },
  ...overrides,
});

describe('OfflineSyncService — offline sync acceptance', () => {
  const previousSecret = process.env.SECRET_KEY;

  beforeAll(() => {
    process.env.SECRET_KEY = 'offline-sync-unit-test-secret';
  });

  afterAll(() => {
    if (previousSecret === undefined) delete process.env.SECRET_KEY;
    else process.env.SECRET_KEY = previousSecret;
  });

  it('stores the pending action encrypted and audits queue and sync', async () => {
    const { service, rows, eventsFor } = setup();
    const incident: SubmitOfflineActionDto = {
      actionId: ACTION_2,
      actionType: OfflineSyncActionType.INCIDENT,
      clientRecordedAt: '2026-11-14T11:30:00.000Z',
      visitId: VISIT,
      payload: { details: 'Client slipped near the stairs' },
    };

    const res = await service.submitActions(dsp, [clockIn(), incident], NOW);

    expect(res.data.summary.synced).toBe(2);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.payloadCiphertext).not.toContain('stairs');
      expect(
        Buffer.from(row.payloadCiphertext, 'base64').toString('utf8'),
      ).not.toContain('stairs');
      expect(row.status).toBe(OfflineSyncStatus.SYNCED);
      expect(row.source).toBe('OFFLINE');
    }
    const incidentRow = rows.find((r) => r.actionId === ACTION_2)!;
    expect(
      decryptOfflineSyncPayload(
        {
          keyVersion: incidentRow.keyVersion,
          iv: incidentRow.payloadIv,
          tag: incidentRow.payloadTag,
          ciphertext: incidentRow.payloadCiphertext,
        },
        { orgId: ORG, actionId: ACTION_2 },
      ),
    ).toEqual({ details: 'Client slipped near the stairs' });
    expect(eventsFor(ACTION_1)).toEqual([
      OfflineSyncEventType.QUEUED,
      OfflineSyncEventType.SYNCED,
    ]);
  });

  it('never applies the same action id twice', async () => {
    const { service, applier, eventsFor } = setup();

    await service.submitActions(dsp, [clockIn()], NOW);
    const again = await service.submitActions(dsp, [clockIn()], NOW);

    expect(applier.apply).toHaveBeenCalledTimes(1);
    expect(again.data.results[0]).toMatchObject({
      outcome: 'synced',
      duplicate: true,
    });
    expect(eventsFor(ACTION_1)).toContain(OfflineSyncEventType.DUPLICATE);
  });

  it('rejects an action id reused for different content', async () => {
    const { service, applier } = setup();

    await service.submitActions(dsp, [clockIn()], NOW);
    const reused = await service.submitActions(
      dsp,
      [clockIn({ clientRecordedAt: '2026-11-14T11:45:00.000Z' })],
      NOW,
    );

    expect(applier.apply).toHaveBeenCalledTimes(1);
    expect(reused.data.results[0].outcome).toBe('rejected');
  });

  it('keeps a failed action visible as failed and syncs it on retry', async () => {
    const { service, rows, applier, eventsFor } = setup();
    applier.apply.mockRejectedValueOnce(
      new OfflineSyncNotReadyError('The clock-in for this visit has not synced yet'),
    );

    const first = await service.submitActions(dsp, [clockIn()], NOW);
    expect(first.data.results[0].outcome).toBe('failed');
    expect(rows[0].status).toBe(OfflineSyncStatus.FAILED);
    expect(rows[0].retryCount).toBe(1);
    expect(rows[0].nextRetryAt).toBeInstanceOf(Date);

    const failed = await service.listActions(dsp, {
      status: OfflineSyncStatus.FAILED,
    });
    expect(failed.data.total).toBe(1);

    const retried = await service.submitActions(dsp, [clockIn()], NOW);
    expect(retried.data.results[0].outcome).toBe('synced');
    expect(rows[0].status).toBe(OfflineSyncStatus.SYNCED);
    expect(applier.apply).toHaveBeenCalledTimes(2);
    expect(eventsFor(ACTION_1)).toEqual([
      OfflineSyncEventType.QUEUED,
      OfflineSyncEventType.FAILED,
      OfflineSyncEventType.RETRIED,
      OfflineSyncEventType.SYNCED,
    ]);
  });

  it('surfaces conflicts instead of overwriting, until a reviewer resolves them', async () => {
    const { service, rows, applier } = setup();
    applier.apply.mockRejectedValueOnce(
      new OfflineSyncConflictError(
        'Server already has a different clock-in time for this visit',
        { field: 'startedAt' },
      ),
    );

    const first = await service.submitActions(dsp, [clockIn()], NOW);
    expect(first.data.results[0]).toMatchObject({
      outcome: 'conflict',
      reason: 'Server already has a different clock-in time for this visit',
    });
    expect(rows[0].conflictDetails).toEqual({ field: 'startedAt' });

    // Re-uploading does not force it through.
    const again = await service.submitActions(dsp, [clockIn()], NOW);
    expect(again.data.results[0].outcome).toBe('conflict');
    expect(applier.apply).toHaveBeenCalledTimes(1);

    await expect(
      service.resolveAction(dsp, rows[0].id, {
        resolution: OfflineSyncResolution.KEEP_CLIENT,
        note: 'mine',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const resolved = await service.resolveAction(
      admin,
      rows[0].id,
      { resolution: OfflineSyncResolution.KEEP_SERVER, note: 'Server is right' },
      NOW,
    );
    expect(resolved.data.status).toBe(OfflineSyncStatus.DISCARDED);
    expect(applier.apply).toHaveBeenCalledTimes(1);
  });

  it('keeps offline time records unofficial until compliance is confirmed', async () => {
    const { service, rows } = setup();
    await service.submitActions(dsp, [clockIn()], NOW);

    expect(rows[0].official).toBe(false);
    expect(rows[0].complianceStatus).toBe(
      OfflineSyncComplianceStatus.PENDING_REVIEW,
    );

    await expect(
      service.confirmCompliance(dsp, rows[0].id, {
        decision: OfflineSyncComplianceStatus.CONFIRMED,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rows[0].official).toBe(false);

    const confirmed = await service.confirmCompliance(
      admin,
      rows[0].id,
      { decision: OfflineSyncComplianceStatus.CONFIRMED, note: 'EVV ok' },
      NOW,
    );
    expect(confirmed.data.official).toBe(true);
    expect(rows[0].official).toBe(true);
    expect(rows[0].complianceStatus).toBe(OfflineSyncComplianceStatus.CONFIRMED);
  });

  it('does not let a DSP see another user’s actions', async () => {
    const { service } = setup();
    await service.submitActions(dsp, [clockIn()], NOW);

    const other: AuthTokenPayload = {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      org_id: ORG,
      role: Roles.DSP,
    };
    const list = await service.listActions(other, {});
    expect(list.data.total).toBe(0);
  });
});

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';
const VISIT_ID = '33333333-3333-4333-8333-333333333333';
const REQ_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REQ_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REQ_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const batchDsp = {
  id: DSP_ID,
  org_id: ORG_ID,
  role: Roles.DSP,
} as AuthTokenPayload;

function item(overrides: Partial<OfflineSyncItemDto>): OfflineSyncItemDto {
  return {
    type: 'BREAK_START',
    clientRequestId: REQ_A,
    visitId: VISIT_ID,
    ...overrides,
  } as OfflineSyncItemDto;
}

function build() {
  const offlineBreakService = {
    recordBreakEvent: jest.fn(
      (
        _visitId: string,
        dto: { clientRequestId: string; clientCapturedAt?: string },
      ) =>
        Promise.resolve({
          syncStatus: 'synced',
          deduplicated: false,
          id: `log-${dto.clientRequestId}`,
          capturedAt: dto.clientCapturedAt ?? null,
        }),
    ),
  };
  const shiftIncidentService = {
    createWithReceipt: jest.fn().mockResolvedValue({
      incident: {
        id: 'incident-1',
        occurredAt: new Date('2026-01-01T10:05:00Z'),
      },
      deduplicated: true,
    }),
  };
  const logger = { error: jest.fn(), log: jest.fn(), warn: jest.fn() };
  const service = new OfflineSyncService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    logger as never,
    {} as never,
    {} as never,
    {} as never,
    offlineBreakService as never,
    shiftIncidentService as never,
  );
  return { service, offlineBreakService, shiftIncidentService };
}

const BUNDLE_DSP = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const CLIENT_A = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const CLIENT_B = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const CLIENT_UNASSIGNED = 'ffffffff-ffff-4fff-ffff-ffffffffffff';

const patient = (id: string, firstName: string) => ({
  id,
  orgId: ORG,
  firstName,
  lastName: 'Doe',
  address: '1 Main St',
  buildingNumber: null,
  apartmentNumber: '2B',
  county: 'King',
  phone: '555-0100',
  primaryContactName: 'Jane',
  primaryContactPhone: '555-0101',
  notes: 'Allergic to peanuts',
  carePlanLabels: [
    { id: 'c1', label: 'Check blood sugar', category: 'CHECKLIST' },
  ],
  medicationSupportAccessToken: 'secret-token',
  medicationSupportPasswordHash: 'secret-hash',
  updatedAt: new Date('2026-01-01T00:00:00Z'),
});

describe('OfflineSyncService.syncBatch', () => {
  it('applies items in capture order and returns results in request order', async () => {
    const { service, offlineBreakService } = build();

    const { results, summary } = await service.syncBatch(
      [
        item({
          type: 'BREAK_END',
          clientRequestId: REQ_B,
          clientCapturedAt: '2026-01-01T10:15:00Z',
        }),
        item({
          type: 'BREAK_START',
          clientRequestId: REQ_A,
          clientCapturedAt: '2026-01-01T10:00:00Z',
        }),
      ],
      batchDsp,
    );

    const appliedOrder = offlineBreakService.recordBreakEvent.mock.calls.map(
      ([, dto]) => dto.clientRequestId,
    );
    expect(appliedOrder).toEqual([REQ_A, REQ_B]);
    expect(results.map((r) => r.clientRequestId)).toEqual([REQ_B, REQ_A]);
    expect(results.map((r) => r.index)).toEqual([0, 1]);
    expect(summary).toEqual({
      synced: 2,
      duplicate: 0,
      rejected: 0,
      failed: 0,
    });
  });

  it('routes incident reports and reports replays as duplicate', async () => {
    const { service, shiftIncidentService } = build();

    const { results } = await service.syncBatch(
      [
        item({
          type: 'INCIDENT_REPORT',
          clientRequestId: REQ_C,
          clientCapturedAt: '2026-01-01T10:05:00Z',
          details: 'Client fell',
        }),
      ],
      batchDsp,
    );

    expect(shiftIncidentService.createWithReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        visitId: VISIT_ID,
        clientRequestId: REQ_C,
        clientCapturedAt: '2026-01-01T10:05:00Z',
        details: 'Client fell',
      }),
      batchDsp,
    );
    expect(results[0]).toMatchObject({
      syncStatus: 'duplicate',
      id: 'incident-1',
      capturedAt: '2026-01-01T10:05:00.000Z',
    });
  });

  it('keeps going when one item is rejected or fails', async () => {
    const { service, offlineBreakService } = build();
    offlineBreakService.recordBreakEvent
      .mockRejectedValueOnce(
        new BadRequestException('Break must be started before ending.'),
      )
      .mockRejectedValueOnce(new Error('connection reset'));

    const { results, summary } = await service.syncBatch(
      [
        item({ type: 'BREAK_END', clientRequestId: REQ_A }),
        item({ type: 'BREAK_START', clientRequestId: REQ_B }),
        item({ type: 'BREAK_START', clientRequestId: REQ_C }),
      ],
      batchDsp,
    );

    expect(results.map((r) => r.syncStatus)).toEqual([
      'rejected',
      'failed',
      'synced',
    ]);
    expect(results[0]).toMatchObject({
      httpStatus: 400,
      reason: 'Break must be started before ending.',
    });
    expect(results[1].reason).not.toContain('connection reset');
    expect(summary).toEqual({
      synced: 1,
      duplicate: 0,
      rejected: 1,
      failed: 1,
    });
  });

  it('returns an empty result for an empty queue', async () => {
    const { service } = build();
    await expect(service.syncBatch([], batchDsp)).resolves.toEqual({
      results: [],
      summary: { synced: 0, duplicate: 0, rejected: 0, failed: 0 },
    });
  });
});

describe('OfflineSyncService', () => {
  const caregiverPatientRepo = { find: jest.fn() };
  const patientRepo = { find: jest.fn() };
  const qb = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };
  const planRepo = { createQueryBuilder: jest.fn(() => qb) };

  let service: OfflineSyncService;
  const now = new Date('2026-11-14T10:00:00.000Z');

  beforeEach(() => {
    jest.clearAllMocks();
    qb.getMany.mockResolvedValue([]);
    service = new OfflineSyncService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      caregiverPatientRepo as never,
      patientRepo as never,
      planRepo as never,
      {} as never,
      {} as never,
    );
  });

  it('rejects a token without user or org', async () => {
    await expect(service.getBundle({ id: BUNDLE_DSP })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.getBundle({ org_id: ORG })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('returns only clients assigned to the signed-in DSP', async () => {
    caregiverPatientRepo.find.mockResolvedValue([
      { clientId: CLIENT_A },
      { clientId: CLIENT_B },
    ]);
    // Repo returns an extra unassigned row; it must be dropped.
    patientRepo.find.mockResolvedValue([
      patient(CLIENT_A, 'Ann'),
      patient(CLIENT_B, 'Bob'),
      patient(CLIENT_UNASSIGNED, 'Eve'),
    ]);

    const res = await service.getBundle({ id: BUNDLE_DSP, org_id: ORG }, now);
    const bundle = res.data as OfflineBundle;

    expect(caregiverPatientRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: BUNDLE_DSP }),
      }),
    );
    expect(patientRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ orgId: ORG }),
      }),
    );
    expect(bundle.clients.map((c) => c.id).sort()).toEqual(
      [CLIENT_A, CLIENT_B].sort(),
    );
    expect(bundle.syncedAt).toBe(now.toISOString());
    expect(bundle.schemaVersion).toBe(OFFLINE_BUNDLE_SCHEMA_VERSION);
    expect(bundle.staleAfterSeconds).toBeGreaterThan(0);
    expect(bundle.dspId).toBe(BUNDLE_DSP);
    expect(bundle.offlineUnavailable.map((f) => f.key)).toEqual(
      OFFLINE_UNAVAILABLE_FEATURES.map((f) => f.key),
    );
  });

  it('includes name, address, essential details and care plan but no secrets', async () => {
    caregiverPatientRepo.find.mockResolvedValue([{ clientId: CLIENT_A }]);
    patientRepo.find.mockResolvedValue([patient(CLIENT_A, 'Ann')]);

    const bundle = (await service.getBundle({ id: BUNDLE_DSP, org_id: ORG }, now))
      .data as OfflineBundle;
    const client = bundle.clients[0];

    expect(client).toMatchObject({
      firstName: 'Ann',
      lastName: 'Doe',
      address: '1 Main St',
      apartmentNumber: '2B',
      phone: '555-0100',
      primaryContactName: 'Jane',
      primaryContactPhone: '555-0101',
      notes: 'Allergic to peanuts',
    });
    expect(client.carePlan).toEqual([
      {
        id: 'c1',
        label: 'Check blood sugar',
        category: 'CHECKLIST',
        actionable: true,
      },
    ]);
    const serialized = JSON.stringify(client);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('secret-hash');
  });

  it('attaches applicable, approved emergency plans only', async () => {
    caregiverPatientRepo.find.mockResolvedValue([
      { clientId: CLIENT_A },
      { clientId: CLIENT_B },
    ]);
    patientRepo.find.mockResolvedValue([
      patient(CLIENT_A, 'Ann'),
      patient(CLIENT_B, 'Bob'),
    ]);
    qb.getMany.mockResolvedValue([
      {
        id: 'global',
        name: 'Fire',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.FORM,
        formSubmission: {
          status: FormSubmissionStatus.SUBMITTED,
          deletedAt: null,
          data: { step1: 'Evacuate' },
          templateVersion: { schema: { fields: [] }, version: 3 },
        },
        updatedAt: now,
      },
      {
        id: 'only-a',
        name: 'Seizure',
        scope: EmergencyPlanScope.CLIENTS,
        clientIds: [CLIENT_A],
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        file: {
          id: 'file-1',
          originalFilename: 'seizure.pdf',
          mimeType: 'application/pdf',
          deletedAt: null,
        },
        updatedAt: now,
      },
      {
        id: 'draft',
        name: 'Draft',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.FORM,
        formSubmission: {
          status: FormSubmissionStatus.DRAFT,
          deletedAt: null,
          data: {},
          templateVersion: null,
        },
        updatedAt: now,
      },
    ]);

    const bundle = (await service.getBundle({ id: BUNDLE_DSP, org_id: ORG }, now))
      .data as OfflineBundle;
    const a = bundle.clients.find((c) => c.id === CLIENT_A)!;
    const b = bundle.clients.find((c) => c.id === CLIENT_B)!;

    expect(a.emergencyPlans.map((p) => p.id)).toEqual(['global', 'only-a']);
    expect(b.emergencyPlans.map((p) => p.id)).toEqual(['global']);
    expect(a.emergencyPlans[0].instructions).toEqual({
      data: { step1: 'Evacuate' },
      schema: { fields: [] },
      templateVersion: 3,
    });
    expect(a.emergencyPlans[1].document).toEqual({
      fileId: 'file-1',
      originalFilename: 'seizure.pdf',
      mimeType: 'application/pdf',
      availableOffline: false,
    });
    expect(qb.where).toHaveBeenCalledWith('plan.org_id = :orgId', {
      orgId: ORG,
    });
  });

  it('returns an empty bundle when the DSP has no assignments', async () => {
    caregiverPatientRepo.find.mockResolvedValue([]);

    const bundle = (await service.getBundle({ id: BUNDLE_DSP, org_id: ORG }, now))
      .data as OfflineBundle;

    expect(bundle.clients).toEqual([]);
    expect(patientRepo.find).not.toHaveBeenCalled();
    expect(planRepo.createQueryBuilder).not.toHaveBeenCalled();
  });
});
