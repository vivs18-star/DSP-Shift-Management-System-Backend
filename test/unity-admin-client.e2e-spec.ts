/**
 * Integration coverage for the system Unity Admin client.
 * Uses a throwaway Postgres database and synthetic labels only —
 * never the application DB, never real client data.
 *
 * Run: npm run test:e2e -- --testPathPatterns=unity-admin-client --runInBand --forceExit
 */
import 'dotenv/config';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DataSource } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Roles, UserStatus } from '../src/common/constants';
import {
  assignUnityAdminToDsp,
  ensureUnityAdminClient,
  findUnityAdminClient,
  UNITY_ADMIN_CLIENT,
} from '../src/modules/patient/unity-admin-client';

const MARKER = 'E2E_UNITY_ADMIN';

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

describe('Unity Admin client (integration e2e)', () => {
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
      'DROP DATABASE IF EXISTS rg_unity_admin_e2e_tmp WITH (FORCE)',
    );
    await admin.query('CREATE DATABASE rg_unity_admin_e2e_tmp');

    ds = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: 'rg_unity_admin_e2e_tmp',
      entities: [
        TestOrganization,
        TestRole,
        TestUser,
        TestOrgUser,
        TestPatient,
        TestCaregiverPatient,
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
        'DROP DATABASE IF EXISTS rg_unity_admin_e2e_tmp WITH (FORCE)',
      );
      await admin.destroy();
    }
  });

  it('creates one Unity Admin client per org and assigns it to the DSP', async () => {
    const organizationRepo = ds.getRepository(TestOrganization);
    const patientRepo = ds.getRepository(TestPatient);
    const caregiverRepo = ds.getRepository(TestCaregiverPatient);
    const roleRepo = ds.getRepository(TestRole);
    const userRepo = ds.getRepository(TestUser);
    const orgUserRepo = ds.getRepository(TestOrgUser);

    const organization = await organizationRepo.save(
      organizationRepo.create({ name: `${MARKER} Org` }),
    );

    const role = await roleRepo.save(
      roleRepo.create({
        name: 'DSP',
        slug: Roles.DSP,
      }),
    );

    const dsp = await userRepo.save(
      userRepo.create({
        firstName: MARKER,
        lastName: 'Dsp',
        email: 'dsp@unity-admin-e2e.test',
        phone: '0000000000',
        roleId: role.id,
        status: UserStatus.ACTIVE,
      }),
    );
    await orgUserRepo.save({ userId: dsp.id, orgId: organization.id });

    const created = await ensureUnityAdminClient(
      patientRepo as never,
      organization.id,
    );
    expect(created.firstName).toBe(UNITY_ADMIN_CLIENT.firstName);
    expect(created.lastName).toBe(UNITY_ADMIN_CLIENT.lastName);
    expect(created.orgId).toBe(organization.id);

    const reused = await ensureUnityAdminClient(
      patientRepo as never,
      organization.id,
    );
    expect(reused.id).toBe(created.id);
    expect(await patientRepo.count({ where: { orgId: organization.id } })).toBe(
      1,
    );

    const assigned = await assignUnityAdminToDsp(
      patientRepo as never,
      caregiverRepo as never,
      organization.id,
      dsp.id,
    );
    expect(assigned.id).toBe(created.id);
    await assignUnityAdminToDsp(
      patientRepo as never,
      caregiverRepo as never,
      organization.id,
      dsp.id,
    );
    expect(await caregiverRepo.count({ where: { userId: dsp.id } })).toBe(1);

    const visibleToDsp = await patientRepo
      .createQueryBuilder('patients')
      .innerJoin(
        TestCaregiverPatient,
        'caregiverPatients',
        'caregiverPatients.patient_id = patients.id AND caregiverPatients.user_id = :userId',
        { userId: dsp.id },
      )
      .where('patients.org_id = :orgId', { orgId: organization.id })
      .getMany();

    expect(visibleToDsp).toHaveLength(1);
    expect(visibleToDsp[0].id).toBe(created.id);
    expect(
      await findUnityAdminClient(patientRepo as never, organization.id),
    ).toMatchObject({ id: created.id });
  });
});
