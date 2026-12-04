/**
 * Org/tenant enforcement (issue #835) end-to-end: real JwtAuthGuard +
 * JwtStrategy + ShiftScheduleController/Service with an in-memory repository,
 * so no database is required.
 *
 * Covers: allow (own org), cross-org read/write deny, missing-org deny
 * (fail closed, no default org), and client-supplied org_id escalation deny.
 *
 * Run:
 *   npm run test:e2e -- --testPathPatterns=org-tenant-enforcement
 */
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { Roles } from '../src/common/constants';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { JwtStrategy } from '../src/common/strategies/jwt.strategy';
import { AuthSessionService } from '../src/modules/auth/auth-session.service';
import {
  ORG_CONTEXT_MISMATCH_MESSAGE,
  ORG_CONTEXT_REQUIRED_MESSAGE,
} from '../src/common/tenant/org-context';
import { CaregiverPatient } from '../src/modules/caregiver-patient/entities/caregiver-patient.entity';
import { DspAvailabilityService } from '../src/modules/dsp-availability/dsp-availability.service';
import { Patient } from '../src/modules/patient/entities/patient.entity';
import { ShiftScheduleException } from '../src/modules/shift-schedule/entities/shift-schedule-exception.entity';
import { ShiftScheduleSlot } from '../src/modules/shift-schedule/entities/shift-schedule-slot.entity';
import { ShiftSchedule } from '../src/modules/shift-schedule/entities/shift-schedule.entity';
import { ShiftScheduleMaterializerService } from '../src/modules/shift-schedule/shift-schedule-materializer.service';
import { ShiftScheduleController } from '../src/modules/shift-schedule/shift-schedule.controller';
import { ShiftScheduleService } from '../src/modules/shift-schedule/shift-schedule.service';
import { User } from '../src/modules/user/entities/user.entity';
import { Visit } from '../src/modules/visit/entities/visit.entity';

const JWT_SECRET = 'org-tenant-enforcement-e2e-secret';
const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const SCHEDULE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCHEDULE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

type ScheduleRow = { id: string; orgId: string; status: string };

describe('Org/tenant enforcement on public APIs (e2e)', () => {
  let app: INestApplication;
  const jwt = new JwtService({ secret: JWT_SECRET });

  const rows: ScheduleRow[] = [
    { id: SCHEDULE_A, orgId: ORG_A, status: 'ACTIVE' },
    { id: SCHEDULE_B, orgId: ORG_B, status: 'ACTIVE' },
  ];

  const scheduleRepo = {
    findOne: jest.fn(
      ({ where }: { where: { id?: string; orgId?: unknown } }) =>
        Promise.resolve(
          rows.find(
            (row) => row.id === where.id && row.orgId === where.orgId,
          ) ?? null,
        ),
    ),
    update: jest.fn((_id: string, _patch: unknown) =>
      Promise.resolve({ affected: 1 }),
    ),
  };

  const tokenFor = (payload: Record<string, unknown>) =>
    `Bearer ${jwt.sign({
      email: 'admin@tenant-e2e.test',
      role: Roles.ADMIN,
      ...payload,
    })}`;

  const orgAAdmin = () => tokenFor({ id: 'admin-a', org_id: ORG_A });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [ShiftScheduleController],
      providers: [
        JwtStrategy,
        {
          provide: AuthSessionService,
          useValue: { assertAccessSessionUsable: () => Promise.resolve() },
        },
        {
          provide: ConfigService,
          useValue: { get: () => JWT_SECRET },
        },
        ShiftScheduleService,
        { provide: getRepositoryToken(ShiftSchedule), useValue: scheduleRepo },
        { provide: getRepositoryToken(ShiftScheduleSlot), useValue: {} },
        { provide: getRepositoryToken(ShiftScheduleException), useValue: {} },
        { provide: getRepositoryToken(Patient), useValue: {} },
        { provide: getRepositoryToken(CaregiverPatient), useValue: {} },
        { provide: getRepositoryToken(Visit), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        {
          provide: ShiftScheduleMaterializerService,
          useValue: {
            materialize: jest.fn(),
            cancelFutureScheduled: jest.fn(),
          },
        },
        { provide: DspAvailabilityService, useValue: {} },
      ],
    })
      // Role/RBAC checks are out of scope here; JwtAuthGuard is the real one.
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(() => {
    scheduleRepo.update.mockClear();
    scheduleRepo.findOne.mockClear();
  });

  it('allows a credential to read its own org resource', async () => {
    const res = await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_A}`)
      .set('Authorization', orgAAdmin())
      .expect(200);

    expect(res.body.data).toEqual(
      expect.objectContaining({ id: SCHEDULE_A, orgId: ORG_A }),
    );
  });

  it('allows a credential to write its own org resource', async () => {
    await request(app.getHttpServer())
      .post(`/shift-schedule/${SCHEDULE_A}/pause`)
      .set('Authorization', orgAAdmin())
      .expect(201);

    expect(scheduleRepo.update).toHaveBeenCalledWith(
      SCHEDULE_A,
      expect.anything(),
    );
  });

  it('denies reading another org resource (404, not disclosed)', async () => {
    await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_B}`)
      .set('Authorization', orgAAdmin())
      .expect(404);
  });

  it('denies writing another org resource and changes nothing', async () => {
    await request(app.getHttpServer())
      .post(`/shift-schedule/${SCHEDULE_B}/pause`)
      .set('Authorization', orgAAdmin())
      .expect(404);

    expect(scheduleRepo.update).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests (401)', async () => {
    await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_A}`)
      .expect(401);
  });

  it('fails closed (403) for a credential without org context — no default org', async () => {
    const res = await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_A}`)
      .set('Authorization', tokenFor({ id: 'legacy-user' }))
      .expect(403);

    expect(res.body.message).toBe(ORG_CONTEXT_REQUIRED_MESSAGE);
    expect(scheduleRepo.findOne).not.toHaveBeenCalled();
  });

  it('does not let a client-supplied org_id grant org context', async () => {
    await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_B}`)
      .query({ org_id: ORG_B })
      .set('Authorization', tokenFor({ id: 'legacy-user' }))
      .expect(403);
  });

  it('rejects org_id escalation in the query string (403)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_B}`)
      .query({ org_id: ORG_B })
      .set('Authorization', orgAAdmin())
      .expect(403);

    expect(res.body.message).toBe(ORG_CONTEXT_MISMATCH_MESSAGE);
  });

  it('rejects orgId escalation in the request body (403) and changes nothing', async () => {
    await request(app.getHttpServer())
      .post(`/shift-schedule/${SCHEDULE_B}/pause`)
      .send({ orgId: ORG_B })
      .set('Authorization', orgAAdmin())
      .expect(403);

    expect(scheduleRepo.update).not.toHaveBeenCalled();
  });

  it('accepts a client-supplied org id equal to the credential org', async () => {
    await request(app.getHttpServer())
      .get(`/shift-schedule/${SCHEDULE_A}`)
      .query({ org_id: ORG_A })
      .set('Authorization', orgAAdmin())
      .expect(200);
  });
});
