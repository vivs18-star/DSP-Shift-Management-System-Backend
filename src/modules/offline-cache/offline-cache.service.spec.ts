/**
 * Offline acceptance test (RG-MOB-06): simulates the paths a DSP device takes
 * to fill and reopen its offline cache, and checks that unauthorized access
 * is prevented.
 */
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Roles, UserStatus } from '@common/constants';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
  EmergencyPlanStatus,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import {
  decryptOfflineCachePayload,
  deriveOfflineCacheKey,
  type OfflineCacheEnvelope,
} from './offline-cache-crypto.util';
import {
  buildOfflineCacheFreshness,
  DEFAULT_OFFLINE_CACHE_TTL_HOURS,
  OfflineCacheService,
  type OfflineCachePayload,
} from './offline-cache.service';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const DSP_A = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const DSP_B = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const CLIENT_A = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const CLIENT_B = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';

const NOW = new Date('2026-11-14T12:00:00.000Z');
const FUTURE_EXP = Math.floor(NOW.getTime() / 1000) + 24 * 3600;

const plan = (
  id: string,
  status: EmergencyPlanStatus,
  clientIds: string[] = [],
) => ({
  id,
  orgId: ORG,
  name: `Plan ${id}`,
  scope: clientIds.length
    ? EmergencyPlanScope.CLIENTS
    : EmergencyPlanScope.GLOBAL,
  clientIds,
  sourceType: EmergencyPlanSourceType.FORM,
  status,
  version: 1,
  template: null,
  formSubmission: null,
  file: null,
  deletedAt: null,
  updatedAt: new Date('2026-11-13T10:00:00.000Z'),
});

describe('OfflineCacheService — offline acceptance', () => {
  const previousSecret = process.env.SECRET_KEY;

  const assignments: Record<string, string[]> = {
    [DSP_A]: [CLIENT_A],
    [DSP_B]: [CLIENT_B],
  };
  const patients = [
    {
      id: CLIENT_A,
      orgId: ORG,
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: '5550001',
      address: '1 Main St',
      buildingNumber: null,
      apartmentNumber: null,
      primaryContactName: null,
      primaryContactPhone: null,
      carePlanLabels: [{ id: 'l1', label: 'Meds' }],
      updatedAt: new Date('2026-11-12T09:00:00.000Z'),
    },
    {
      id: CLIENT_B,
      orgId: ORG,
      firstName: 'Alan',
      lastName: 'Turing',
      phone: '5550002',
      address: '2 Main St',
      buildingNumber: null,
      apartmentNumber: null,
      primaryContactName: null,
      primaryContactPhone: null,
      carePlanLabels: null,
      updatedAt: new Date('2026-11-12T09:00:00.000Z'),
    },
  ];

  const caregiverPatientRepo = {
    find: jest.fn(({ where }: { where: { userId: string } }) =>
      Promise.resolve(
        (assignments[where.userId] ?? []).map((clientId) => ({ clientId })),
      ),
    ),
  };
  // Deliberately returns every patient: the service must still filter to assignments.
  const patientRepo = { find: jest.fn(() => Promise.resolve(patients)) };
  const userRepo = {
    findOne: jest.fn(() =>
      Promise.resolve({ id: DSP_A, status: UserStatus.ACTIVE }),
    ),
  };
  const emergencyPlanService = {
    findCurrentPlansForClients: jest.fn(() =>
      Promise.resolve([
        plan('global-approved', EmergencyPlanStatus.APPROVED),
        plan('a-approved', EmergencyPlanStatus.APPROVED, [CLIENT_A, CLIENT_B]),
        plan('a-withdrawn', EmergencyPlanStatus.WITHDRAWN, [CLIENT_A]),
        plan('a-superseded', EmergencyPlanStatus.SUPERSEDED, [CLIENT_A]),
      ]),
    ),
  };
  const authSessionService = {
    assertSessionActive: jest.fn(() => Promise.resolve()),
  };

  let service: OfflineCacheService;

  const dspA = {
    id: DSP_A,
    org_id: ORG,
    role: Roles.DSP,
    login_key: 'login-a',
    exp: FUTURE_EXP,
  };

  const openSnapshot = (
    envelope: OfflineCacheEnvelope,
    user: { id: string; org_id: string; login_key: string },
  ) =>
    decryptOfflineCachePayload<OfflineCachePayload>(
      envelope,
      deriveOfflineCacheKey({
        userId: user.id,
        orgId: user.org_id,
        loginKey: user.login_key,
      }),
    );

  beforeAll(() => {
    process.env.SECRET_KEY = 'offline-acceptance-test-secret';
  });

  afterAll(() => {
    if (previousSecret === undefined) delete process.env.SECRET_KEY;
    else process.env.SECRET_KEY = previousSecret;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OfflineCacheService(
      patientRepo as never,
      caregiverPatientRepo as never,
      userRepo as never,
      emergencyPlanService as never,
      authSessionService as never,
    );
  });

  it('returns an encrypted snapshot that holds no plaintext client data', async () => {
    const result = await service.getSnapshot(dspA, NOW);
    const serialized = JSON.stringify(result);

    expect(result.data.envelope.alg).toBe('aes-256-gcm');
    // Base64/hex never contain spaces or quotes, so these cannot match by chance.
    expect(serialized).not.toContain('Lovelace');
    expect(serialized).not.toContain('1 Main St');
    expect(serialized).not.toContain('"firstName"');

    const opened = openSnapshot(result.data.envelope, dspA);
    expect(opened.clients.map((c) => c.firstName)).toEqual(['Ada']);
  });

  it("does not include another DSP's clients, even if the query returned them", async () => {
    const result = await service.getSnapshot(dspA, NOW);
    const opened = openSnapshot(result.data.envelope, dspA);

    expect(opened.clients.map((c) => c.id)).toEqual([CLIENT_A]);
    expect(JSON.stringify(opened)).not.toContain('Turing');
    // Plan assignments to clients DSP A cannot see are stripped too.
    const shared = opened.emergencyPlans.find((p) => p.id === 'a-approved');
    expect(shared?.clientIds).toEqual([CLIENT_A]);
  });

  it("another DSP cannot open DSP A's cached snapshot", async () => {
    const result = await service.getSnapshot(dspA, NOW);
    expect(() =>
      openSnapshot(result.data.envelope, {
        id: DSP_B,
        org_id: ORG,
        login_key: 'login-b',
      }),
    ).toThrow();
  });

  it('the same DSP cannot open the cache with a key from a later login', async () => {
    const result = await service.getSnapshot(dspA, NOW);
    expect(() =>
      openSnapshot(result.data.envelope, { ...dspA, login_key: 'login-new' }),
    ).toThrow();
  });

  it('never presents withdrawn or superseded plans as the current approved plan', async () => {
    const result = await service.getSnapshot(dspA, NOW);
    const opened = openSnapshot(result.data.envelope, dspA);
    const ids = opened.emergencyPlans.map((p) => p.id);

    expect(ids).toEqual(['global-approved', 'a-approved']);
    expect(ids).not.toContain('a-withdrawn');
    expect(ids).not.toContain('a-superseded');
    expect(
      opened.emergencyPlans.every(
        (p) =>
          p.status === EmergencyPlanStatus.APPROVED &&
          p.isCurrentApproved === true &&
          p.verifiedAt === NOW.toISOString(),
      ),
    ).toBe(true);
    expect(result.data.replaceExisting).toBe(true);
  });

  it('returns staleness and expiry metadata so stale data can be marked and refreshed', async () => {
    const result = await service.getSnapshot(dspA, NOW);

    expect(result.data.serverTimestamp).toBe(NOW.toISOString());
    expect(result.data.cacheTtlHours).toBe(DEFAULT_OFFLINE_CACHE_TTL_HOURS);
    expect(new Date(result.data.staleAfter).getTime()).toBeGreaterThan(
      NOW.getTime(),
    );
    expect(result.data.expiresAt).toBe(
      new Date(
        NOW.getTime() + DEFAULT_OFFLINE_CACHE_TTL_HOURS * 3600_000,
      ).toISOString(),
    );
    expect(result.data.accessExpiresAt).toBe(
      new Date(FUTURE_EXP * 1000).toISOString(),
    );
    expect(result.data.lastUpdatedAt).toBe('2026-11-13T10:00:00.000Z');
  });

  it('a later successful refresh moves the freshness window forward', async () => {
    const first = await service.getSnapshot(dspA, NOW);
    const later = new Date(NOW.getTime() + 2 * 3600_000);
    const second = await service.getSnapshot(dspA, later);

    expect(second.data.serverTimestamp).toBe(later.toISOString());
    expect(new Date(second.data.staleAfter).getTime()).toBeGreaterThan(
      new Date(first.data.staleAfter).getTime(),
    );
  });

  it('refuses a logged-out / revoked session', async () => {
    authSessionService.assertSessionActive.mockRejectedValueOnce(
      new UnauthorizedException('Session has been signed out or revoked'),
    );
    await expect(service.getSnapshot(dspA, NOW)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(caregiverPatientRepo.find).not.toHaveBeenCalled();
  });

  it('refuses expired access, for both snapshot and key', async () => {
    const expired = { ...dspA, exp: Math.floor(NOW.getTime() / 1000) - 1 };
    await expect(service.getSnapshot(expired, NOW)).rejects.toThrow(
      'Access has expired',
    );
    await expect(service.getCacheKey(expired, NOW)).rejects.toThrow(
      'Access has expired',
    );
  });

  it('refuses inactive accounts', async () => {
    userRepo.findOne.mockResolvedValueOnce({
      id: DSP_A,
      status: UserStatus.INACTIVE,
    });
    await expect(service.getCacheKey(dspA, NOW)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses non-DSP roles and sessions without a login key', async () => {
    await expect(
      service.getSnapshot({ ...dspA, role: Roles.FAMILY }, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.getSnapshot({ ...dspA, login_key: undefined }, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('issues a key that opens only this session snapshot', async () => {
    const keyResult = await service.getCacheKey(dspA, NOW);
    const snapshot = await service.getSnapshot(dspA, NOW);

    expect(keyResult.data.keyId).toBe(snapshot.data.keyId);
    const opened = decryptOfflineCachePayload<OfflineCachePayload>(
      snapshot.data.envelope,
      Buffer.from(keyResult.data.key, 'base64'),
    );
    expect(opened.userId).toBe(DSP_A);
  });

  it('buildOfflineCacheFreshness reports null access expiry when unknown', () => {
    expect(buildOfflineCacheFreshness(NOW, undefined).accessExpiresAt).toBe(
      null,
    );
  });
});
