import { DataSource } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { GuardianQaAccountResult } from './guardian-qa-accounts.util';
import {
  QA_CLIENT_FIRST_NAME,
  QA_SEED_MARKER,
  seedGuardianQaTestData,
} from './guardian-qa-test-data.util';

type Row = Record<string, any> & { id: string };

/** Minimal in-memory TypeORM repository: equality `where`, create/save/update. */
function createTable(seed: Row[] = []) {
  const rows: Row[] = [...seed];
  let nextId = rows.length + 1;
  const matches = (row: Row, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const repo = {
    rows,
    findOne: async ({ where }: { where: Record<string, unknown> }) =>
      rows.find((row) => matches(row, where)) ?? null,
    find: async ({ where }: { where?: Record<string, unknown> } = {}) =>
      rows.filter((row) => matches(row, where)),
    create: (data: Record<string, unknown>) => ({ ...data }),
    save: async (data: Record<string, unknown>) => {
      const row = { ...data, id: `row-${nextId++}` } as Row;
      rows.push(row);
      return row;
    },
    update: async (id: string, patch: Record<string, unknown>) => {
      const row = rows.find((candidate) => candidate.id === id);
      if (row) Object.assign(row, patch);
    },
  };
  return repo;
}

const ORG_ID = 'org-1';
const NOW = new Date('2026-11-15T15:00:00Z');
const TESTING_ENV = { BRANCH_NAME: 'testing' } as NodeJS.ProcessEnv;

const ACCOUNTS: GuardianQaAccountResult[] = [
  {
    email: 'guardian-qa-unitydspapi-role1@503cm.com',
    userId: 'user-dsp',
    action: 'created',
    role: 'DSP',
    orgId: ORG_ID,
  },
  {
    email: 'guardian-qa-unitydspapi-role2@503cm.com',
    userId: 'user-cc',
    action: 'created',
    role: 'CARE_COORDINATOR',
    orgId: ORG_ID,
  },
  {
    email: 'guardian-qa-unitydspapi-role3@503cm.com',
    userId: 'user-admin',
    action: 'created',
    role: 'ADMIN',
    orgId: ORG_ID,
  },
];

function createFakeDataSource() {
  const tables = {
    patients: createTable([
      // A real client in the same org: must never be touched.
      { id: 'real-client', orgId: ORG_ID, firstName: 'Jane', lastName: 'Doe' },
    ]),
    caregiverPatients: createTable(),
    users: createTable([
      {
        id: 'user-cc',
        email: 'guardian-qa-unitydspapi-role2@503cm.com',
        firstName: 'Guardian',
        lastName: 'Coordinator',
      },
    ]),
    careCoordinators: createTable(),
    careCoordinatorPatients: createTable(),
    visits: createTable(),
    trackingLogs: createTable(),
  };
  const byEntity = new Map<unknown, unknown>([
    [Patient, tables.patients],
    [CaregiverPatient, tables.caregiverPatients],
    [User, tables.users],
    [CareCoordinator, tables.careCoordinators],
    [CareCoordinatorPatient, tables.careCoordinatorPatients],
    [Visit, tables.visits],
    [VisitTrackingLog, tables.trackingLogs],
  ]);
  const manager = { getRepository: (entity: unknown) => byEntity.get(entity) };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  } as unknown as DataSource;
  return { dataSource, tables };
}

describe('Guardian QA test data (#1307)', () => {
  it('gives each role clients, a care plan and shifts', async () => {
    const { dataSource, tables } = createFakeDataSource();

    const result = await seedGuardianQaTestData(dataSource, ACCOUNTS, {
      env: TESTING_ENV,
      now: NOW,
    });

    expect(result).toEqual({
      clients: 3,
      dspAssignments: 2,
      coordinatorAssignments: 3,
      visitsCreated: 3,
    });

    const qaClients = tables.patients.rows.filter(
      (row) => row.firstName === QA_CLIENT_FIRST_NAME,
    );
    expect(qaClients).toHaveLength(3);
    for (const client of qaClients) {
      expect(client.orgId).toBe(ORG_ID);
      expect(client.carePlanLabels.length).toBeGreaterThan(0);
      expect(client.monthlyHoursAllocation).toBeGreaterThan(0);
    }

    // DSP: assigned clients, a current and an upcoming shift.
    expect(
      tables.caregiverPatients.rows.every((row) => row.userId === 'user-dsp'),
    ).toBe(true);
    const visits = tables.visits.rows;
    expect(visits.every((visit) => visit.notes === QA_SEED_MARKER)).toBe(true);
    expect(visits.every((visit) => visit.dspId === 'user-dsp')).toBe(true);
    const running = visits.find((v) => v.status === SHIFT_STATUS.RUNNING);
    expect(running?.startedAt.getTime()).toBeLessThan(NOW.getTime());
    expect(running?.endedAt).toBeUndefined();
    const upcoming = visits.find((v) => v.status === SHIFT_STATUS.SCHEDULED);
    expect(upcoming?.scheduledStartAt.getTime()).toBeGreaterThan(
      NOW.getTime(),
    );
    expect(visits.some((v) => v.status === SHIFT_STATUS.APPROVED)).toBe(true);
    expect(tables.trackingLogs.rows).toHaveLength(1);

    // Coordinator: a profile linked to the user and every QA client.
    expect(tables.careCoordinators.rows).toHaveLength(1);
    expect(tables.careCoordinators.rows[0]).toMatchObject({
      orgId: ORG_ID,
      userId: 'user-cc',
      email: 'guardian-qa-unitydspapi-role2@503cm.com',
    });
    expect(tables.careCoordinatorPatients.rows).toHaveLength(3);

    // The real client is untouched.
    expect(tables.patients.rows[0]).toEqual({
      id: 'real-client',
      orgId: ORG_ID,
      firstName: 'Jane',
      lastName: 'Doe',
    });
  });

  it('is idempotent across deploys', async () => {
    const { dataSource, tables } = createFakeDataSource();
    await seedGuardianQaTestData(dataSource, ACCOUNTS, {
      env: TESTING_ENV,
      now: NOW,
    });
    const counts = () => ({
      patients: tables.patients.rows.length,
      caregiverPatients: tables.caregiverPatients.rows.length,
      careCoordinators: tables.careCoordinators.rows.length,
      careCoordinatorPatients: tables.careCoordinatorPatients.rows.length,
      visits: tables.visits.rows.length,
    });
    const before = counts();

    const again = await seedGuardianQaTestData(dataSource, ACCOUNTS, {
      env: TESTING_ENV,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    });

    expect(again?.visitsCreated).toBe(0);
    expect(counts()).toEqual(before);
  });

  it('keeps the QA running and upcoming shifts current on later deploys', async () => {
    const { dataSource, tables } = createFakeDataSource();
    await seedGuardianQaTestData(dataSource, ACCOUNTS, {
      env: TESTING_ENV,
      now: NOW,
    });

    const twoDaysLater = new Date(NOW.getTime() + 2 * 24 * 60 * 60 * 1000);
    const result = await seedGuardianQaTestData(dataSource, ACCOUNTS, {
      env: TESTING_ENV,
      now: twoDaysLater,
    });

    // Nothing new is added: the existing QA shifts are moved forward.
    expect(result?.visitsCreated).toBe(0);
    expect(tables.visits.rows).toHaveLength(3);
    const running = tables.visits.rows.filter(
      (v) => v.status === SHIFT_STATUS.RUNNING,
    );
    expect(running).toHaveLength(1);
    const ageHours =
      (twoDaysLater.getTime() - running[0].startedAt.getTime()) / 3600000;
    expect(ageHours).toBeLessThan(12);
    const upcoming = tables.visits.rows.filter(
      (v) => v.status === SHIFT_STATUS.SCHEDULED,
    );
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0].scheduledStartAt.getTime()).toBeGreaterThan(
      twoDaysLater.getTime(),
    );
  });

  it('refuses to run on production', async () => {
    const { dataSource, tables } = createFakeDataSource();
    await expect(
      seedGuardianQaTestData(dataSource, ACCOUNTS, {
        env: { BRANCH_NAME: 'main' },
      }),
    ).rejects.toThrow(/production/);
    await expect(
      seedGuardianQaTestData(dataSource, ACCOUNTS, {
        env: { APP_ENV: 'production' },
      }),
    ).rejects.toThrow(/production/);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(tables.visits.rows).toHaveLength(0);
  });

  it('skips when no account has an organization', async () => {
    const { dataSource } = createFakeDataSource();
    const result = await seedGuardianQaTestData(
      dataSource,
      ACCOUNTS.map((account) => ({ ...account, orgId: null })),
      { env: TESTING_ENV },
    );
    expect(result).toBeNull();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
