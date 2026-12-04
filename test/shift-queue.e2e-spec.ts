/**
 * 2:1 / 1:1 queued clock-in (PENDING_CLOCKIN) e2e.
 * Throwaway Postgres + synthetic markers only — never the app DB, never real PHI.
 *
 * Covers:
 * - 2:1 client: a 3rd DSP is queued; when an active DSP clocks out the queued
 *   DSP is clocked in automatically and leaves the queue
 * - 1:1 client: a 2nd DSP is queued
 * - First come, first served with several queued DSPs
 * - Leave Queue: no time record, everyone behind moves up
 * - Two clock-outs at once never go over the client's ratio
 *
 * Run: npm run test:e2e -- --testPathPatterns=shift-queue --runInBand --forceExit
 */
import 'dotenv/config';
import { DataSource, EntityManager } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Roles, SHIFT_STATUS, UserStatus } from '../src/common/constants';
import { Entities } from '../src/config/type-orm/entities';
import { VisitService } from '../src/modules/visit/visit.service';
import { Visit } from '../src/modules/visit/entities/visit.entity';
import { Patient } from '../src/modules/patient/entities/patient.entity';
import { User } from '../src/modules/user/entities/user.entity';
import { Role } from '../src/modules/roles/entities/role.entity';
import { Organization } from '../src/modules/organization/entities/organization.entity';

const DB_NAME = 'rg_shift_queue_e2e_tmp';
const MARKER = 'E2E_SHIFT_QUEUE';

type QueueService = {
  resolveClockInExclusivity: (
    manager: EntityManager,
    clientId: string,
    orgId: string,
    requestedStatus: string,
  ) => Promise<{ status: string; queuePosition?: number }>;
  activateQueuedVisits: (clientId: string, orgId: string) => Promise<Visit[]>;
  leaveQueue: (
    visitId: string,
    actor: { id?: string; org_id?: string; role?: string },
  ) => Promise<unknown>;
  getQueueForClient: (
    clientId: string,
    orgId: string,
  ) => Promise<{
    data: {
      clientName: string;
      queue: Array<{
        visitId: string;
        dspId: string;
        queuePosition: number;
        waitingSince: Date;
      }>;
      activeVisits: Array<{ dspId: string; dspName: string }>;
      activeCount: number;
      maxSlots: number;
    };
  }>;
};

describe('Queued clock-in for 2:1 and 1:1 clients (integration e2e)', () => {
  let admin: DataSource;
  let ds: DataSource;
  let service: QueueService;
  let orgId: string;
  let dspRoleId: string;
  let dspCounter = 0;
  let clockOffsetMs = 0;

  const notifications: Array<{ userId: string; title: string }> = [];

  beforeAll(async () => {
    const password = process.env.DB_PASSWORD ?? process.env.PGPASSWORD ?? '';
    const host = process.env.DB_HOST ?? 'localhost';
    const port = Number(process.env.DB_PORT ?? 5432);
    const user = process.env.DB_USER ?? 'postgres';

    admin = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: 'postgres',
    });
    await admin.initialize();
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB_NAME}`);

    ds = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: DB_NAME,
      entities: [...Entities],
      namingStrategy: new SnakeNamingStrategy(),
      synchronize: true,
    });
    await ds.initialize();

    const internals = Object.create(VisitService.prototype) as Record<
      string,
      unknown
    >;
    internals.dataSource = ds;
    internals.visitRepository = ds.getRepository(Visit);
    internals.patientRepository = ds.getRepository(Patient);
    internals.userRepository = ds.getRepository(User);
    internals.logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    internals.notificationService = {
      saveAndEmitNotification: jest.fn(
        (userId: string, payload: { title: string }) => {
          notifications.push({ userId, title: payload.title });
          return Promise.resolve();
        },
      ),
      saveAndEmitBulkNotifications: jest.fn(
        (rows: Array<{ userId: string; title: string }>) => {
          notifications.push(
            ...rows.map((r) => ({ userId: r.userId, title: r.title })),
          );
          return Promise.resolve();
        },
      ),
    };
    internals.blackoutTimeService = {
      findMatchingBlackouts: jest.fn().mockResolvedValue([]),
      findUsableApprovedExceptionAmong: jest.fn().mockResolvedValue(null),
      consumeException: jest.fn().mockResolvedValue(undefined),
    };
    internals.careSessionService = {
      onVisitBecameRunning: jest.fn().mockResolvedValue(undefined),
      onVisitEnded: jest.fn().mockResolvedValue(undefined),
    };
    service = internals as unknown as QueueService;

    const org = await ds.getRepository(Organization).save(
      ds.getRepository(Organization).create({
        name: `${MARKER} Org`,
        dataRetention: 7,
      }),
    );
    orgId = org.id;

    const role = await ds.getRepository(Role).save(
      ds.getRepository(Role).create({
        name: `${MARKER} DSP`,
        slug: `${Roles.DSP}-${MARKER.toLowerCase()}`,
      }),
    );
    dspRoleId = role.id;
  }, 120_000);

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
      await admin.destroy();
    }
  });

  beforeEach(() => {
    notifications.length = 0;
  });

  async function seedClient(twoToOne: boolean): Promise<Patient> {
    const repo = ds.getRepository(Patient);
    return repo.save(
      repo.create({
        orgId,
        firstName: MARKER,
        lastName: twoToOne ? 'TwoToOne' : 'OneToOne',
        allowTwoToOneCare: twoToOne,
        allowThreeToOneCare: false,
      }),
    );
  }

  async function seedDsp(label: string): Promise<User> {
    dspCounter += 1;
    const repo = ds.getRepository(User);
    return repo.save(
      repo.create({
        firstName: MARKER,
        lastName: label,
        email: `dsp${dspCounter}@shift-queue-e2e.test`,
        phone: `55500${String(dspCounter).padStart(5, '0')}`,
        roleId: dspRoleId,
        status: UserStatus.ACTIVE,
      }),
    );
  }

  /** Mirrors the clock-in path: decide RUNNING vs PENDING_CLOCKIN under the client lock, then save. */
  async function clockIn(client: Patient, dsp: User): Promise<Visit> {
    clockOffsetMs += 1000;
    const startedAt = new Date(Date.UTC(2026, 10, 13, 15, 0, 0) + clockOffsetMs);
    return ds.transaction(async (manager) => {
      const resolved = await service.resolveClockInExclusivity(
        manager,
        client.id,
        orgId,
        SHIFT_STATUS.RUNNING,
      );
      return manager.save(
        manager.create(Visit, {
          orgId,
          clientId: client.id,
          dspId: dsp.id,
          startedAt,
          status: resolved.status,
          ...(resolved.queuePosition != null
            ? { queuePosition: resolved.queuePosition }
            : {}),
        }),
      );
    });
  }

  /** Mirrors the clock-out path: complete the shift, then fill free slots from the queue. */
  async function clockOut(visit: Visit): Promise<Visit[]> {
    await ds.getRepository(Visit).update(visit.id, {
      status: SHIFT_STATUS.COMPLETED,
      endedAt: new Date(),
    });
    return service.activateQueuedVisits(visit.clientId, orgId);
  }

  async function reload(visit: Visit): Promise<Visit> {
    const found = await ds
      .getRepository(Visit)
      .findOne({ where: { id: visit.id }, withDeleted: true });
    if (!found) throw new Error(`visit ${visit.id} vanished`);
    return found;
  }

  it('2:1 — the 3rd DSP is queued and clocked in automatically when one of the two clocks out', async () => {
    const client = await seedClient(true);
    const dsp1 = await seedDsp('One');
    const dsp2 = await seedDsp('Two');
    const dsp3 = await seedDsp('Three');

    const v1 = await clockIn(client, dsp1);
    const v2 = await clockIn(client, dsp2);
    const v3 = await clockIn(client, dsp3);

    expect(v1.status).toBe(SHIFT_STATUS.RUNNING);
    expect(v2.status).toBe(SHIFT_STATUS.RUNNING);
    expect(v3.status).toBe(SHIFT_STATUS.PENDING_CLOCKIN);
    expect(v3.queuePosition).toBe(1);

    const before = await service.getQueueForClient(client.id, orgId);
    expect(before.data.maxSlots).toBe(2);
    expect(before.data.activeCount).toBe(2);
    expect(before.data.queue.map((q) => q.dspId)).toEqual([dsp3.id]);
    expect(before.data.queue[0].queuePosition).toBe(1);
    expect(new Date(before.data.queue[0].waitingSince).getTime()).toBe(
      new Date(v3.startedAt).getTime(),
    );
    expect(before.data.activeVisits.map((a) => a.dspId).sort()).toEqual(
      [dsp1.id, dsp2.id].sort(),
    );

    const promoted = await clockOut(v1);
    expect(promoted.map((p) => p.id)).toEqual([v3.id]);

    const after3 = await reload(v3);
    expect(after3.status).toBe(SHIFT_STATUS.RUNNING);
    expect(after3.queuePosition).toBeNull();
    expect(after3.activatedAt).toBeTruthy();
    // The clock-in time stays the original attempt time.
    expect(new Date(after3.startedAt).getTime()).toBe(
      new Date(v3.startedAt).getTime(),
    );

    const after = await service.getQueueForClient(client.id, orgId);
    expect(after.data.queue).toHaveLength(0);
    expect(after.data.activeCount).toBe(2);
    expect(notifications).toContainEqual({
      userId: dsp3.id,
      title: 'Clock-in Activated',
    });
  });

  it('1:1 — the 2nd DSP is queued, never two running at once', async () => {
    const client = await seedClient(false);
    const dspA = await seedDsp('SoloA');
    const dspB = await seedDsp('SoloB');

    const a = await clockIn(client, dspA);
    const b = await clockIn(client, dspB);
    expect(a.status).toBe(SHIFT_STATUS.RUNNING);
    expect(b.status).toBe(SHIFT_STATUS.PENDING_CLOCKIN);
    expect(b.queuePosition).toBe(1);

    expect(await service.activateQueuedVisits(client.id, orgId)).toEqual([]);
    expect((await reload(b)).status).toBe(SHIFT_STATUS.PENDING_CLOCKIN);

    await clockOut(a);
    expect((await reload(b)).status).toBe(SHIFT_STATUS.RUNNING);
  });

  it('promotes the first-queued DSP first and moves the next one up', async () => {
    const client = await seedClient(true);
    const [d1, d2, d3, d4] = await Promise.all(
      ['O1', 'O2', 'O3', 'O4'].map((l) => seedDsp(l)),
    );
    const v1 = await clockIn(client, d1);
    await clockIn(client, d2);
    const q1 = await clockIn(client, d3);
    const q2 = await clockIn(client, d4);
    expect([q1.queuePosition, q2.queuePosition]).toEqual([1, 2]);

    await clockOut(v1);

    expect((await reload(q1)).status).toBe(SHIFT_STATUS.RUNNING);
    const next = await reload(q2);
    expect(next.status).toBe(SHIFT_STATUS.PENDING_CLOCKIN);
    expect(next.queuePosition).toBe(1);
  });

  it('Leave Queue cancels the pending clock-in without a time record and moves the queue up', async () => {
    const client = await seedClient(true);
    const [d1, d2, d3, d4] = await Promise.all(
      ['L1', 'L2', 'L3', 'L4'].map((l) => seedDsp(l)),
    );
    const v1 = await clockIn(client, d1);
    await clockIn(client, d2);
    const q1 = await clockIn(client, d3);
    const q2 = await clockIn(client, d4);

    await service.leaveQueue(q1.id, {
      id: d3.id,
      org_id: orgId,
      role: Roles.DSP,
    });

    const left = await reload(q1);
    expect(left.status).toBe(SHIFT_STATUS.CANCELLED);
    expect(left.deletedAt).toBeTruthy();
    expect(left.endedAt).toBeNull();
    expect(left.activatedAt).toBeNull();
    expect(left.hoursSubtracted).toBe(false);

    const behind = await reload(q2);
    expect(behind.queuePosition).toBe(1);

    const queue = await service.getQueueForClient(client.id, orgId);
    expect(queue.data.queue.map((q) => q.visitId)).toEqual([q2.id]);

    // The DSP who left is never promoted.
    await clockOut(v1);
    expect((await reload(q1)).status).toBe(SHIFT_STATUS.CANCELLED);
    expect((await reload(q2)).status).toBe(SHIFT_STATUS.RUNNING);

    await expect(
      service.leaveQueue(q2.id, { id: d4.id, org_id: orgId, role: Roles.DSP }),
    ).rejects.toThrow('no longer waiting');
  });

  it('two clock-outs at the same time never go over the 2:1 ratio', async () => {
    const client = await seedClient(true);
    const dsps = await Promise.all(
      ['S1', 'S2', 'S3', 'S4', 'S5'].map((l) => seedDsp(l)),
    );
    const active1 = await clockIn(client, dsps[0]);
    const active2 = await clockIn(client, dsps[1]);
    const q1 = await clockIn(client, dsps[2]);
    const q2 = await clockIn(client, dsps[3]);
    const q3 = await clockIn(client, dsps[4]);

    await ds.getRepository(Visit).update([active1.id, active2.id], {
      status: SHIFT_STATUS.COMPLETED,
      endedAt: new Date(),
    });
    const [first, second] = await Promise.all([
      service.activateQueuedVisits(client.id, orgId),
      service.activateQueuedVisits(client.id, orgId),
    ]);

    const promotedIds = [...first, ...second].map((v) => v.id).sort();
    expect(promotedIds).toEqual([q1.id, q2.id].sort());

    const running = await ds.getRepository(Visit).count({
      where: { clientId: client.id, status: SHIFT_STATUS.RUNNING },
    });
    expect(running).toBe(2);
    const last = await reload(q3);
    expect(last.status).toBe(SHIFT_STATUS.PENDING_CLOCKIN);
    expect(last.queuePosition).toBe(1);
  });
});
