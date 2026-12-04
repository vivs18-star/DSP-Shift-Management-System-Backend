import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import type { Visit } from '@modules/visit/entities/visit.entity';
import type { Patient } from '@modules/patient/entities/patient.entity';
import type { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  OfflineClockAction,
  OfflineClockEvent,
  OfflineClockEventStatus,
  OfflineClockReviewFlag,
} from './entities/offline-clock-event.entity';
import { OfflineClockService } from './offline-clock.service';
import type { OfflineClockEventDto } from './dto/offline-clock.dto';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_DSP = '99999999-9999-4999-8999-999999999999';
const CLIENT_ID = '33333333-3333-4333-8333-333333333333';
const VISIT_ID = '44444444-4444-4444-8444-444444444444';
const EVT_IN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EVT_OUT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const NOW = new Date('2026-11-14T12:00:00.000Z');
const dsp = {
  id: DSP_ID,
  org_id: ORG_ID,
  role: Roles.DSP,
} as AuthTokenPayload;

type Where = Record<string, unknown>;

/**
 * In-memory stand-in for the offline_clock_events table, so a "restart" is
 * just a fresh service instance over the same store.
 */
function createEventStore() {
  const rows: OfflineClockEvent[] = [];
  let seq = 0;
  const matches = (row: OfflineClockEvent, where: Where) =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        return true; // FindOperators (Not/IsNull/Between) — ignore in the fake.
      }
      return (row as unknown as Record<string, unknown>)[key] === value;
    });
  const repo = {
    findOne: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.find((r) => matches(r, where)) ?? null),
    ),
    find: jest.fn(({ where }: { where: Where }) =>
      Promise.resolve(rows.filter((r) => matches(r, where))),
    ),
    create: jest.fn((data: Partial<OfflineClockEvent>) => ({ ...data })),
    save: jest.fn((entity: OfflineClockEvent) => {
      const existing = rows.find((r) => r.id && r.id === entity.id);
      if (existing) {
        Object.assign(existing, entity);
        return Promise.resolve(existing);
      }
      const saved = {
        ...entity,
        id: `evt-${++seq}`,
      } as OfflineClockEvent;
      rows.push(saved);
      return Promise.resolve(saved);
    }),
  };
  return { rows, repo };
}

function buildService(
  store: ReturnType<typeof createEventStore>,
  overrides: {
    visit?: Partial<Visit> | null;
    visits?: Partial<Visit>[];
    patients?: Partial<Patient>[];
    assignments?: Partial<CaregiverPatient>[];
  } = {},
) {
  const visitRepo = {
    findOne: jest.fn().mockResolvedValue(
      overrides.visit === undefined
        ? {
            id: VISIT_ID,
            dspId: DSP_ID,
            clientId: CLIENT_ID,
            status: SHIFT_STATUS.SCHEDULED,
            startedAt: null,
            endedAt: null,
          }
        : overrides.visit,
    ),
    find: jest.fn().mockResolvedValue(overrides.visits ?? []),
    update: jest.fn(),
    save: jest.fn(),
  };
  const patientRepo = {
    findOne: jest.fn().mockResolvedValue({ id: CLIENT_ID }),
    find: jest.fn().mockResolvedValue(overrides.patients ?? []),
  };
  const assignmentRepo = {
    findOne: jest.fn().mockResolvedValue(
      overrides.assignments?.[0] ?? { id: 'cp-1' },
    ),
    find: jest.fn().mockResolvedValue(overrides.assignments ?? []),
  };
  const service = new OfflineClockService(
    store.repo as unknown as Repository<OfflineClockEvent>,
    visitRepo as unknown as Repository<Visit>,
    patientRepo as unknown as Repository<Patient>,
    assignmentRepo as unknown as Repository<CaregiverPatient>,
  );
  return { service, visitRepo, patientRepo, assignmentRepo };
}

function event(overrides: Partial<OfflineClockEventDto> = {}) {
  return {
    clientEventId: EVT_IN,
    action: OfflineClockAction.CLOCK_IN,
    visitId: VISIT_ID,
    deviceCapturedAt: '2026-11-14T09:00:00.000Z',
    deviceTimezone: 'America/Los_Angeles',
    location: {
      latitude: 45.5,
      longitude: -122.6,
      accuracyMeters: 12,
      capturedAt: '2026-11-14T08:59:58.000Z',
    },
    ...overrides,
  } as OfflineClockEventDto;
}

describe('OfflineClockService.syncClockEvents', () => {
  it('stores queued clock-in/out with device time and location, unofficial', async () => {
    const store = createEventStore();
    const { service, visitRepo } = buildService(store);

    const results = await service.syncClockEvents(
      {
        events: [
          event({
            clientEventId: EVT_OUT,
            action: OfflineClockAction.CLOCK_OUT,
            deviceCapturedAt: '2026-11-14T11:00:00.000Z',
          }),
          event(),
        ],
      },
      dsp,
      NOW,
    );

    // Answered in request order even though processed in device-time order.
    expect(results.map((r) => [r.clientEventId, r.outcome])).toEqual([
      [EVT_OUT, 'accepted'],
      [EVT_IN, 'accepted'],
    ]);
    expect(results.every((r) => r.isOfficial === false)).toBe(true);
    expect(results[0].reviewFlags).toEqual([]);

    expect(store.rows).toHaveLength(2);
    const clockIn = store.rows.find((r) => r.clientEventId === EVT_IN)!;
    expect(clockIn).toMatchObject({
      orgId: ORG_ID,
      dspId: DSP_ID,
      clientId: CLIENT_ID,
      visitId: VISIT_ID,
      action: OfflineClockAction.CLOCK_IN,
      deviceTimezone: 'America/Los_Angeles',
      locationAvailable: true,
      latitude: 45.5,
      longitude: -122.6,
      locationAccuracyMeters: 12,
      status: OfflineClockEventStatus.PENDING_REVIEW,
      isOfficial: false,
    });
    expect(clockIn.deviceCapturedAt.toISOString()).toBe(
      '2026-11-14T09:00:00.000Z',
    );
    expect(clockIn.locationCapturedAt?.toISOString()).toBe(
      '2026-11-14T08:59:58.000Z',
    );

    // Official shift times are never touched by an offline sync.
    expect(visitRepo.update).not.toHaveBeenCalled();
    expect(visitRepo.save).not.toHaveBeenCalled();
  });

  it('accepts an event with no location fix and records why', async () => {
    const store = createEventStore();
    const { service } = buildService(store);

    const [result] = await service.syncClockEvents(
      {
        events: [
          event({
            location: undefined,
            locationUnavailableReason: 'PERMISSION_DENIED',
          }),
        ],
      },
      dsp,
      NOW,
    );

    expect(result.outcome).toBe('accepted');
    expect(result.reviewFlags).toEqual([
      OfflineClockReviewFlag.LOCATION_UNAVAILABLE,
    ]);
    expect(store.rows[0]).toMatchObject({
      locationAvailable: false,
      latitude: null,
      longitude: null,
      locationUnavailableReason: 'PERMISSION_DENIED',
    });
  });

  it('treats a retried upload (e.g. after an app restart) as a duplicate', async () => {
    const store = createEventStore();
    const first = buildService(store).service;
    await first.syncClockEvents({ events: [event()] }, dsp, NOW);

    // New instance over the same table = server/app restart between retries.
    const second = buildService(store).service;
    const [retry] = await second.syncClockEvents(
      { events: [event()] },
      dsp,
      NOW,
    );

    expect(retry.outcome).toBe('duplicate');
    expect(retry.id).toBe(store.rows[0].id);
    expect(store.rows).toHaveLength(1);
  });

  it("rejects another DSP's shift without blocking the rest of the batch", async () => {
    const store = createEventStore();
    const { service, visitRepo } = buildService(store);
    visitRepo.findOne
      .mockResolvedValueOnce({
        id: VISIT_ID,
        dspId: OTHER_DSP,
        clientId: CLIENT_ID,
        status: SHIFT_STATUS.SCHEDULED,
      })
      .mockRejectedValueOnce(new NotFoundException('gone'));

    const results = await service.syncClockEvents(
      {
        events: [
          event(),
          event({
            clientEventId: EVT_OUT,
            action: OfflineClockAction.CLOCK_OUT,
            deviceCapturedAt: '2026-11-14T11:00:00.000Z',
          }),
        ],
      },
      dsp,
      NOW,
    );

    expect(results[0]).toMatchObject({ outcome: 'rejected', httpStatus: 403 });
    expect(results[1]).toMatchObject({ outcome: 'rejected', httpStatus: 404 });
    expect(store.rows).toHaveLength(0);
  });

  it('requires an assignment for shift-less clock actions', async () => {
    const store = createEventStore();
    const { service, assignmentRepo } = buildService(store);
    assignmentRepo.findOne.mockResolvedValueOnce(null);

    const [result] = await service.syncClockEvents(
      { events: [event({ visitId: undefined, clientId: CLIENT_ID })] },
      dsp,
      NOW,
    );

    expect(result).toMatchObject({ outcome: 'rejected', httpStatus: 403 });
  });

  it('reports unexpected errors as failed with a generic reason', async () => {
    const store = createEventStore();
    store.repo.save.mockRejectedValueOnce(new Error('connection reset'));
    const { service } = buildService(store);

    const [result] = await service.syncClockEvents(
      { events: [event()] },
      dsp,
      NOW,
    );

    expect(result.outcome).toBe('failed');
    expect(result.reason).not.toContain('connection reset');
  });
});

describe('OfflineClockService.reviewEvent', () => {
  it('only a validated event becomes official, and only once', async () => {
    const store = createEventStore();
    const { service } = buildService(store);
    const [synced] = await service.syncClockEvents(
      { events: [event()] },
      dsp,
      NOW,
    );

    const admin = { id: OTHER_DSP, org_id: ORG_ID, role: Roles.ADMIN };
    const reviewed = await service.reviewEvent(
      synced.id!,
      { decision: OfflineClockEventStatus.VALIDATED, note: 'EVV ok' },
      admin,
      NOW,
    );
    expect(reviewed).toMatchObject({
      status: OfflineClockEventStatus.VALIDATED,
      isOfficial: true,
      reviewedBy: OTHER_DSP,
      reviewNote: 'EVV ok',
    });

    await expect(
      service.reviewEvent(
        synced.id!,
        { decision: OfflineClockEventStatus.REJECTED },
        admin,
        NOW,
      ),
    ).rejects.toThrow('already reviewed');
  });
});

describe('OfflineClockService.getOfflineCache', () => {
  it('splits current and upcoming shifts and returns assigned clients', async () => {
    const store = createEventStore();
    const running = {
      id: 'v-running',
      clientId: CLIENT_ID,
      status: SHIFT_STATUS.RUNNING,
      scheduledStartAt: new Date('2026-11-14T08:00:00Z'),
      scheduledEndAt: new Date('2026-11-14T16:00:00Z'),
    };
    const upcoming = {
      id: 'v-upcoming',
      clientId: CLIENT_ID,
      status: SHIFT_STATUS.SCHEDULED,
      scheduledStartAt: new Date('2026-11-15T08:00:00Z'),
      scheduledEndAt: new Date('2026-11-15T16:00:00Z'),
    };
    const { service, patientRepo } = buildService(store, {
      visits: [running, upcoming],
      assignments: [{ id: 'cp-1', clientId: CLIENT_ID, livesWithClient: true }],
      patients: [{ id: CLIENT_ID, firstName: 'Ann', lastName: 'Lee' }],
    });

    const cache = await service.getOfflineCache(dsp, 7, NOW);

    expect(cache.currentShifts.map((v) => v.id)).toEqual(['v-running']);
    expect(cache.upcomingShifts.map((v) => v.id)).toEqual(['v-upcoming']);
    expect(cache.clients).toEqual([
      expect.objectContaining({
        id: CLIENT_ID,
        assigned: true,
        livesWithClient: true,
      }),
    ]);
    expect(patientRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ orgId: ORG_ID }),
      }),
    );
    expect(cache.pendingClockEvents).toEqual([]);
  });
});
