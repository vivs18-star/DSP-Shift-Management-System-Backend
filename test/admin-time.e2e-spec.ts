/**
 * Admin Time / Unity Admin shift integration e2e.
 * Throwaway Postgres + synthetic markers only — never the app DB, never real PHI.
 *
 * Covers:
 * - Unity Admin system client create + DSP assignment
 * - Mid-shift Admin START/END → ADMIN break intervals + duration
 * - Direct Unity Admin (isAdminOnly) shift + reason requirement
 * - eXPRES units exclude Admin intervals; admin-only shift is non-billable
 *
 * Run: npm run test:e2e -- --testPathPatterns=admin-time --runInBand --forceExit
 */
import 'dotenv/config';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DataSource } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Roles, SHIFT_STATUS, UserStatus } from '../src/common/constants';
import { calculateServiceUnits } from '../src/modules/integrations/eXPRES-export.util';
import {
  assignUnityAdminToDsp,
  ensureUnityAdminClient,
  UNITY_ADMIN_CLIENT,
} from '../src/modules/patient/unity-admin-client';
import {
  hasAdminTime,
  isAdminTimeReasonMissing,
} from '../src/modules/visit/admin-time.util';
import { VisitBreakType } from '../src/modules/visit/entities/visit-break-interval.entity';

const MARKER = 'E2E_ADMIN_TIME';
const ADMIN_START = 'ADMIN_START';
const ADMIN_END = 'ADMIN_END';
const START = 'START';
const END = 'END';

@Entity({ name: 'organizations' })
class TestOrganization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;
}

@Entity({ name: 'roles' })
class TestRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  name: string;

  @Column({ type: 'varchar', length: 50 })
  slug: string;
}

@Entity({ name: 'users' })
class TestUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', name: 'first_name' })
  firstName: string;

  @Column({ type: 'varchar', name: 'last_name' })
  lastName: string;

  @Column({ type: 'varchar' })
  email: string;

  @Column({ type: 'varchar' })
  phone: string;

  @Column({ type: 'uuid', name: 'role_id' })
  roleId: string;

  @Column({ type: 'varchar', default: UserStatus.ACTIVE })
  status: string;
}

@Entity({ name: 'org_users' })
class TestOrgUser {
  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @PrimaryColumn('uuid', { name: 'org_id' })
  orgId: string;
}

@Entity({ name: 'patients' })
class TestPatient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column({ type: 'varchar', nullable: true, name: 'first_name' })
  firstName: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'last_name' })
  lastName: string | null;

  @Column({ type: 'varchar', nullable: true })
  address: string | null;

  @Column({ type: 'varchar' })
  phone: string;

  @Column({ type: 'varchar', nullable: true })
  status: string | null;

  @Column({
    type: 'decimal',
    name: 'available_hours',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  availableHours: number | null;

  @Column({
    type: 'decimal',
    name: 'monthly_hours_allocation',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  monthlyHoursAllocation: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamp', name: 'updated_at', default: () => 'now()' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}

@Entity({ name: 'caregiver_patient' })
class TestCaregiverPatient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column({ name: 'lives_with_client', type: 'boolean', default: false })
  livesWithClient: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}

@Entity({ name: 'visits' })
class TestVisit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'org_id' })
  orgId: string;

  @Column('uuid', { name: 'caregiver_id' })
  dspId: string;

  @Column('uuid', { name: 'patient_id' })
  clientId: string;

  @Column({ type: 'timestamp', name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamp', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  status: string | null;

  @Column({ type: 'boolean', name: 'is_admin_only', default: false })
  isAdminOnly: boolean;

  @Column({ type: 'text', name: 'admin_time_reason', nullable: true })
  adminTimeReason: string | null;

  @Column({ type: 'boolean', default: false })
  draft: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity({ name: 'visit_break_intervals' })
class TestVisitBreakInterval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'visit_id', type: 'uuid' })
  visitId: string;

  @Column({ type: 'varchar', length: 20 })
  type: string;

  @Column({ name: 'started_at', type: 'timestamp' })
  startedAt: Date;

  @Column({ name: 'ended_at', type: 'timestamp' })
  endedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity({ name: 'visit_tracking_logs' })
class TestVisitTrackingLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'visit_id', type: 'uuid' })
  visitId: string;

  @Column({ type: 'varchar', length: 40 })
  status: string;

  @Column({ type: 'timestamp' })
  timestamp: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

/** Mirrors VisitService.buildBreakIntervals Admin pairing for e2e assertions. */
function buildAdminIntervalsFromLogs(
  visitId: string,
  logs: Array<{ status: string; timestamp: Date }>,
  closeOpenAdminAt?: Date,
): Array<{
  visitId: string;
  type: string;
  startedAt: Date;
  endedAt: Date;
}> {
  const sorted = [...logs].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
  );
  const intervals: Array<{
    visitId: string;
    type: string;
    startedAt: Date;
    endedAt: Date;
  }> = [];
  let activeAdmin: { status: string; timestamp: Date } | null = null;

  for (const log of sorted) {
    if (log.status === ADMIN_START) {
      if (activeAdmin) {
        throw new Error('End Admin time before starting another Admin clock.');
      }
      activeAdmin = log;
    } else if (log.status === ADMIN_END) {
      if (!activeAdmin) {
        throw new Error('Admin time must be started before ending.');
      }
      let endedAt = log.timestamp;
      if (activeAdmin.timestamp.getTime() >= endedAt.getTime()) {
        endedAt = new Date(activeAdmin.timestamp.getTime() + 1000);
      }
      intervals.push({
        visitId,
        type: VisitBreakType.ADMIN,
        startedAt: activeAdmin.timestamp,
        endedAt,
      });
      activeAdmin = null;
    }
  }

  if (activeAdmin && closeOpenAdminAt) {
    let endedAt = closeOpenAdminAt;
    if (activeAdmin.timestamp.getTime() >= endedAt.getTime()) {
      endedAt = new Date(activeAdmin.timestamp.getTime() + 1000);
    }
    intervals.push({
      visitId,
      type: VisitBreakType.ADMIN,
      startedAt: activeAdmin.timestamp,
      endedAt,
    });
  }

  return intervals;
}

function sumAdminSeconds(
  intervals: Array<{
    type: VisitBreakType | string;
    startedAt: Date;
    endedAt: Date;
  }>,
): number {
  return intervals
    .filter((row) => String(row.type) === String(VisitBreakType.ADMIN))
    .reduce((total, row) => {
      return (
        total +
        Math.max(
          0,
          Math.floor((row.endedAt.getTime() - row.startedAt.getTime()) / 1000),
        )
      );
    }, 0);
}

function billableHours(options: {
  isAdminOnly?: boolean;
  startedAt: Date;
  endedAt: Date;
  intervals: Array<{ startedAt: Date; endedAt: Date }>;
}): number {
  if (options.isAdminOnly) return 0;
  const shiftHours =
    (options.endedAt.getTime() - options.startedAt.getTime()) /
    (1000 * 60 * 60);
  const breakHours = options.intervals.reduce((total, interval) => {
    return (
      total +
      (interval.endedAt.getTime() - interval.startedAt.getTime()) /
        (1000 * 60 * 60)
    );
  }, 0);
  return Math.max(0, shiftHours - breakHours);
}

describe('Admin Time shifts (integration e2e)', () => {
  let admin: DataSource;
  let ds: DataSource;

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
    await admin.query(
      'DROP DATABASE IF EXISTS rg_admin_time_e2e_tmp WITH (FORCE)',
    );
    await admin.query('CREATE DATABASE rg_admin_time_e2e_tmp');

    ds = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: 'rg_admin_time_e2e_tmp',
      entities: [
        TestOrganization,
        TestRole,
        TestUser,
        TestOrgUser,
        TestPatient,
        TestCaregiverPatient,
        TestVisit,
        TestVisitBreakInterval,
        TestVisitTrackingLog,
      ],
      namingStrategy: new SnakeNamingStrategy(),
      synchronize: true,
    });
    await ds.initialize();
  }, 60_000);

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
    if (admin?.isInitialized) {
      await admin.query(
        'DROP DATABASE IF EXISTS rg_admin_time_e2e_tmp WITH (FORCE)',
      );
      await admin.destroy();
    }
  });

  it('creates mid-shift Admin logs and a direct Unity Admin shift with reason', async () => {
    const organizationRepo = ds.getRepository(TestOrganization);
    const roleRepo = ds.getRepository(TestRole);
    const userRepo = ds.getRepository(TestUser);
    const orgUserRepo = ds.getRepository(TestOrgUser);
    const patientRepo = ds.getRepository(TestPatient);
    const caregiverRepo = ds.getRepository(TestCaregiverPatient);
    const visitRepo = ds.getRepository(TestVisit);
    const breakRepo = ds.getRepository(TestVisitBreakInterval);
    const logRepo = ds.getRepository(TestVisitTrackingLog);

    const organization = await organizationRepo.save(
      organizationRepo.create({ name: `${MARKER} Org` }),
    );
    const role = await roleRepo.save(
      roleRepo.create({ name: 'DSP', slug: Roles.DSP }),
    );
    const dsp = await userRepo.save(
      userRepo.create({
        firstName: MARKER,
        lastName: 'Dsp',
        email: 'dsp@admin-time-e2e.test',
        phone: '0000000001',
        roleId: role.id,
        status: UserStatus.ACTIVE,
      }),
    );
    await orgUserRepo.save({ userId: dsp.id, orgId: organization.id });

    const unityAdmin = await ensureUnityAdminClient(
      patientRepo as never,
      organization.id,
    );
    expect(unityAdmin.firstName).toBe(UNITY_ADMIN_CLIENT.firstName);
    expect(unityAdmin.lastName).toBe(UNITY_ADMIN_CLIENT.lastName);

    await assignUnityAdminToDsp(
      patientRepo as never,
      caregiverRepo as never,
      organization.id,
      dsp.id,
    );

    const regularClient = await patientRepo.save(
      patientRepo.create({
        orgId: organization.id,
        firstName: MARKER,
        lastName: 'Client',
        phone: '0000000002',
        address: `${MARKER} Ave`,
        status: 'ACTIVE',
        availableHours: 40,
        monthlyHoursAllocation: 40,
      }),
    );
    await caregiverRepo.save({
      userId: dsp.id,
      clientId: regularClient.id,
      livesWithClient: false,
    });

    const midShiftStart = new Date('2026-10-28T08:00:00.000Z');
    const adminStart = new Date('2026-10-28T09:00:00.000Z');
    const adminEnd = new Date('2026-10-28T09:30:00.000Z');
    const midShiftEnd = new Date('2026-10-28T10:00:00.000Z');

    const midShift = await visitRepo.save(
      visitRepo.create({
        orgId: organization.id,
        dspId: dsp.id,
        clientId: regularClient.id,
        startedAt: midShiftStart,
        endedAt: midShiftEnd,
        status: SHIFT_STATUS.COMPLETED,
        isAdminOnly: false,
        adminTimeReason: 'Training paperwork',
        draft: false,
      }),
    );

    const midShiftLogs = [
      { status: START, timestamp: midShiftStart },
      { status: ADMIN_START, timestamp: adminStart },
      { status: ADMIN_END, timestamp: adminEnd },
      { status: END, timestamp: midShiftEnd },
    ];
    await logRepo.save(
      midShiftLogs.map((log) =>
        logRepo.create({
          visitId: midShift.id,
          status: log.status,
          timestamp: log.timestamp,
        }),
      ),
    );

    const midShiftIntervals = buildAdminIntervalsFromLogs(
      midShift.id,
      midShiftLogs,
    );
    expect(midShiftIntervals).toHaveLength(1);
    expect(midShiftIntervals[0].type).toBe(VisitBreakType.ADMIN);
    await breakRepo.save(midShiftIntervals.map((row) => breakRepo.create(row)));

    const savedMidIntervals = await breakRepo.find({
      where: { visitId: midShift.id },
    });
    expect(sumAdminSeconds(savedMidIntervals)).toBe(30 * 60);
    expect(
      hasAdminTime({
        isAdminOnly: false,
        intervalTypes: savedMidIntervals.map((row) => row.type),
        shiftLogStatuses: midShiftLogs.map((log) => log.status),
      }),
    ).toBe(true);
    expect(isAdminTimeReasonMissing(midShift.adminTimeReason)).toBe(false);

    expect(
      billableHours({
        startedAt: midShiftStart,
        endedAt: midShiftEnd,
        intervals: savedMidIntervals,
      }),
    ).toBe(1.5);
    expect(
      calculateServiceUnits(
        { startedAt: midShiftStart, endedAt: midShiftEnd },
        savedMidIntervals,
      ),
    ).toBe(6);

    const unityStart = new Date('2026-10-28T12:00:00.000Z');
    const unityEnd = new Date('2026-10-28T14:00:00.000Z');
    const unityShift = await visitRepo.save(
      visitRepo.create({
        orgId: organization.id,
        dspId: dsp.id,
        clientId: unityAdmin.id,
        startedAt: unityStart,
        endedAt: unityEnd,
        status: SHIFT_STATUS.COMPLETED,
        isAdminOnly: true,
        adminTimeReason: 'Office admin tasks',
        draft: false,
      }),
    );
    await logRepo.save([
      logRepo.create({
        visitId: unityShift.id,
        status: START,
        timestamp: unityStart,
      }),
      logRepo.create({
        visitId: unityShift.id,
        status: END,
        timestamp: unityEnd,
      }),
    ]);

    expect(
      hasAdminTime({
        isAdminOnly: unityShift.isAdminOnly,
        shiftLogStatuses: [START, END],
      }),
    ).toBe(true);
    expect(isAdminTimeReasonMissing(unityShift.adminTimeReason)).toBe(false);
    expect(isAdminTimeReasonMissing(null)).toBe(true);
    expect(
      billableHours({
        isAdminOnly: true,
        startedAt: unityStart,
        endedAt: unityEnd,
        intervals: [],
      }),
    ).toBe(0);

    const openAdminStart = new Date('2026-10-28T15:00:00.000Z');
    const openAdminClockOut = new Date('2026-10-28T15:20:00.000Z');
    const openAdminVisit = await visitRepo.save(
      visitRepo.create({
        orgId: organization.id,
        dspId: dsp.id,
        clientId: regularClient.id,
        startedAt: openAdminStart,
        endedAt: openAdminClockOut,
        status: SHIFT_STATUS.COMPLETED,
        isAdminOnly: false,
        adminTimeReason: 'Open Admin closed at clock-out',
        draft: false,
      }),
    );
    const openAdminLogs = [
      { status: START, timestamp: openAdminStart },
      { status: ADMIN_START, timestamp: openAdminStart },
      { status: END, timestamp: openAdminClockOut },
    ];
    const closedOpenAdmin = buildAdminIntervalsFromLogs(
      openAdminVisit.id,
      openAdminLogs,
      openAdminClockOut,
    );
    expect(closedOpenAdmin).toHaveLength(1);
    expect(sumAdminSeconds(closedOpenAdmin)).toBe(20 * 60);
    await breakRepo.save(closedOpenAdmin.map((row) => breakRepo.create(row)));

    const unityAdminVisits = await visitRepo.find({
      where: { clientId: unityAdmin.id, orgId: organization.id },
    });
    expect(unityAdminVisits).toHaveLength(1);
    expect(unityAdminVisits[0].isAdminOnly).toBe(true);
    expect(unityAdminVisits[0].id).toBe(unityShift.id);

    const dspUnityLink = await caregiverRepo.findOne({
      where: { userId: dsp.id, clientId: unityAdmin.id },
    });
    expect(dspUnityLink).toBeTruthy();

    const allLogs = await logRepo.find({
      where: [{ visitId: midShift.id }, { visitId: unityShift.id }],
      order: { timestamp: 'ASC' },
    });
    expect(allLogs.some((log) => log.status === ADMIN_START)).toBe(true);
    expect(allLogs.some((log) => log.status === ADMIN_END)).toBe(true);
  });
});
