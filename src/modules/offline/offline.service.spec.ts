import { ForbiddenException } from '@nestjs/common';
import { Roles } from '@common/constants';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import {
  OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS,
  OFFLINE_BUNDLE_MAX_TTL_SECONDS,
  OFFLINE_BUNDLE_MIN_TTL_SECONDS,
  resolveOfflineBundleTtlSeconds,
} from './offline.constants';
import { OfflineService } from './offline.service';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const USER_ID = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const CLIENT_A = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const CLIENT_B = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const UNITY = 'ffffffff-ffff-4fff-ffff-ffffffffffff';
const OTHER_CLIENT = '99999999-9999-4999-8999-999999999999';
const PLAN_GLOBAL = '11111111-1111-4111-8111-111111111111';
const PLAN_CLIENT = '22222222-2222-4222-8222-222222222222';
const FILE_ID = '33333333-3333-4333-8333-333333333333';

describe('resolveOfflineBundleTtlSeconds', () => {
  it('falls back to the default for missing or invalid values', () => {
    expect(resolveOfflineBundleTtlSeconds(undefined)).toBe(
      OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS,
    );
    expect(resolveOfflineBundleTtlSeconds('')).toBe(
      OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS,
    );
    expect(resolveOfflineBundleTtlSeconds('abc')).toBe(
      OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS,
    );
    expect(resolveOfflineBundleTtlSeconds(-5)).toBe(
      OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS,
    );
  });

  it('clamps to the allowed window', () => {
    expect(resolveOfflineBundleTtlSeconds('10')).toBe(
      OFFLINE_BUNDLE_MIN_TTL_SECONDS,
    );
    expect(resolveOfflineBundleTtlSeconds(10 * 24 * 3600)).toBe(
      OFFLINE_BUNDLE_MAX_TTL_SECONDS,
    );
    expect(resolveOfflineBundleTtlSeconds('3600')).toBe(3600);
  });
});

describe('OfflineService', () => {
  const userRepo = { findOne: jest.fn() };
  const caregiverPatientRepo = { find: jest.fn() };
  const responsiblePartyPatientRepo = { find: jest.fn() };
  const patientRepo = { find: jest.fn() };
  const qb = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };
  const planRepo = { createQueryBuilder: jest.fn(() => qb) };
  const configService = { get: jest.fn() };

  let service: OfflineService;

  const user = { id: USER_ID, org_id: ORG };
  const now = new Date('2026-01-01T00:00:00.000Z');

  const patient = (id: string, firstName: string, lastName: string) => ({
    id,
    orgId: ORG,
    firstName,
    lastName,
    phone: '555-0100',
    primaryContactName: 'Contact',
    primaryContactPhone: '555-0101',
    address: '1 Main St',
    buildingNumber: null,
    apartmentNumber: null,
    county: 'Multnomah',
    status: 'ACTIVE',
    medicationSupportRequired: true,
    medicationSupportAccessToken: 'secret-token',
    medicationSupportPasswordHash: 'secret-hash',
    notes: 'internal admin notes',
    updatedAt: new Date('2025-12-01T00:00:00.000Z'),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    configService.get.mockReturnValue(undefined);
    qb.getMany.mockResolvedValue([]);
    caregiverPatientRepo.find.mockResolvedValue([]);
    responsiblePartyPatientRepo.find.mockResolvedValue([]);
    patientRepo.find.mockResolvedValue([]);
    service = new OfflineService(
      userRepo as never,
      caregiverPatientRepo as never,
      responsiblePartyPatientRepo as never,
      patientRepo as never,
      planRepo as never,
      configService as never,
    );
  });

  it('rejects roles other than DSP / Family', async () => {
    userRepo.findOne.mockResolvedValue({
      id: USER_ID,
      role: { slug: 'ADMIN' },
    });
    await expect(service.getBundle(user)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(patientRepo.find).not.toHaveBeenCalled();
  });

  it('rejects callers without an organization', async () => {
    await expect(service.getBundle({ id: USER_ID })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('returns an empty bundle when the DSP has no assignments', async () => {
    userRepo.findOne.mockResolvedValue({
      id: USER_ID,
      role: { slug: Roles.DSP },
    });
    const { data } = await service.getBundle(user, now);
    expect(data.clients).toEqual([]);
    expect(data.emergencyPlans).toEqual([]);
    expect(planRepo.createQueryBuilder).not.toHaveBeenCalled();
    const expectedExpiry =
      now.getTime() + OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS * 1000;
    expect(data.expiresAt).toBe(new Date(expectedExpiry).toISOString());
  });

  it('builds a DSP bundle scoped to assigned clients and their plans', async () => {
    configService.get.mockReturnValue('3600');
    userRepo.findOne.mockResolvedValue({
      id: USER_ID,
      role: { slug: Roles.DSP },
    });
    caregiverPatientRepo.find.mockResolvedValue([
      { userId: USER_ID, clientId: CLIENT_A },
      { userId: USER_ID, clientId: CLIENT_B },
      { userId: USER_ID, clientId: UNITY },
    ]);
    patientRepo.find.mockResolvedValue([
      patient(CLIENT_A, 'Ada', 'Lovelace'),
      patient(CLIENT_B, 'Bob', 'Builder'),
      patient(UNITY, 'Unity', 'Admin'),
    ]);
    qb.getMany.mockResolvedValue([
      {
        id: PLAN_GLOBAL,
        name: 'Fire',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.FORM,
        template: { id: 't1', name: 'Fire template' },
        formSubmission: {
          id: 's1',
          data: { step: 'Evacuate' },
          templateVersion: { schema: { fields: [] }, version: 2 },
        },
        fileId: null,
        file: null,
        updatedAt: new Date('2025-11-01T00:00:00.000Z'),
      },
      {
        id: PLAN_CLIENT,
        name: 'Seizure',
        scope: EmergencyPlanScope.CLIENTS,
        clientIds: [CLIENT_A, OTHER_CLIENT],
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        template: null,
        formSubmission: null,
        fileId: FILE_ID,
        file: {
          id: FILE_ID,
          originalFilename: 'seizure.pdf',
          mimeType: 'application/pdf',
        },
        updatedAt: new Date('2025-11-02T00:00:00.000Z'),
      },
    ]);

    const { data } = await service.getBundle(user, now);

    expect(data.ttlSeconds).toBe(3600);
    expect(data.generatedAt).toBe(now.toISOString());
    expect(data.expiresAt).toBe('2026-01-01T01:00:00.000Z');
    expect(data.user).toEqual({ id: USER_ID, orgId: ORG, role: Roles.DSP });
    expect(data.cachePolicy.encryptAtRest).toBe(true);
    expect(data.version).toMatch(/^[a-f0-9]{64}$/);

    // Unity Admin system client is excluded.
    expect(data.clients.map((c) => c.id)).toEqual([CLIENT_A, CLIENT_B]);
    const clientA = data.clients[0];
    expect(clientA.emergencyPlanIds).toEqual([PLAN_GLOBAL, PLAN_CLIENT]);
    expect(data.clients[1].emergencyPlanIds).toEqual([PLAN_GLOBAL]);

    // Secrets and admin-only fields never reach the device.
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('secret-hash');
    expect(serialized).not.toContain('internal admin notes');
    // Unassigned client ids on a plan are stripped.
    expect(serialized).not.toContain(OTHER_CLIENT);

    const docPlan = data.emergencyPlans.find((p) => p.id === PLAN_CLIENT);
    expect(docPlan?.clientIds).toEqual([CLIENT_A]);
    expect(docPlan?.document).toEqual({
      fileId: FILE_ID,
      originalFilename: 'seizure.pdf',
      mimeType: 'application/pdf',
    });

    expect(qb.where).toHaveBeenCalledWith('plan.org_id = :orgId', {
      orgId: ORG,
    });
  });

  it('produces a stable version hash for unchanged data', async () => {
    userRepo.findOne.mockResolvedValue({
      id: USER_ID,
      role: { slug: Roles.FAMILY },
    });
    caregiverPatientRepo.find.mockResolvedValue([
      { userId: USER_ID, clientId: CLIENT_A },
    ]);
    patientRepo.find.mockResolvedValue([patient(CLIENT_A, 'Ada', 'Lovelace')]);

    const first = await service.getBundle(user, now);
    const second = await service.getBundle(
      user,
      new Date('2026-01-02T00:00:00.000Z'),
    );
    expect(first.data.version).toBe(second.data.version);
  });

  it('uses responsible-party links for designated representatives', async () => {
    userRepo.findOne.mockResolvedValue({
      id: USER_ID,
      role: { slug: Roles.RESPONSIBLE_PARTY },
    });
    responsiblePartyPatientRepo.find.mockResolvedValue([
      { userId: USER_ID, clientId: CLIENT_B },
    ]);
    patientRepo.find.mockResolvedValue([patient(CLIENT_B, 'Bob', 'Builder')]);

    const { data } = await service.getBundle(user, now);
    expect(caregiverPatientRepo.find).not.toHaveBeenCalled();
    expect(data.clients.map((c) => c.id)).toEqual([CLIENT_B]);
  });
});
