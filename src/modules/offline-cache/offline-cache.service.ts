import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { AuthSessionService } from '@modules/auth/auth-session.service';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  EmergencyPlanService,
  isCurrentEmergencyPlan,
} from '@modules/emergency-plan/emergency-plan.service';
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  deriveOfflineCacheKey,
  encryptOfflineCachePayload,
  OFFLINE_CACHE_CIPHER,
  offlineCacheKeyId,
  type OfflineCacheEnvelope,
  type OfflineCacheKeyContext,
} from './offline-cache-crypto.util';

/** Cached data must not be opened after this long without a successful refresh. */
export const DEFAULT_OFFLINE_CACHE_TTL_HOURS = 72;
/** Cached data older than this is shown as stale ("last updated …"). */
export const DEFAULT_OFFLINE_CACHE_STALE_MINUTES = 60;

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function readPositiveNumberEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getOfflineCacheTtlHours(): number {
  return readPositiveNumberEnv(
    'OFFLINE_CACHE_TTL_HOURS',
    DEFAULT_OFFLINE_CACHE_TTL_HOURS,
  );
}

export function getOfflineCacheStaleMinutes(): number {
  return readPositiveNumberEnv(
    'OFFLINE_CACHE_STALE_MINUTES',
    DEFAULT_OFFLINE_CACHE_STALE_MINUTES,
  );
}

export interface OfflineCacheFreshness {
  serverTimestamp: string;
  cacheTtlHours: number;
  staleAfterMinutes: number;
  /** Show the data as stale (visibly marked) after this instant. */
  staleAfter: string;
  /** Never open the cached data after this instant; it must be wiped. */
  expiresAt: string;
  /** The session's access token expiry; cached data is locked after it unless refreshed. */
  accessExpiresAt: string | null;
}

/**
 * Freshness / retention rules handed to the device with every snapshot.
 * `expiresAt` never outlives the cache TTL; `accessExpiresAt` ties access to
 * the session so expired access cannot keep opening cached client data.
 */
export function buildOfflineCacheFreshness(
  now: Date,
  tokenExpSeconds: number | undefined,
  ttlHours = getOfflineCacheTtlHours(),
  staleMinutes = getOfflineCacheStaleMinutes(),
): OfflineCacheFreshness {
  const nowMs = now.getTime();
  return {
    serverTimestamp: now.toISOString(),
    cacheTtlHours: ttlHours,
    staleAfterMinutes: staleMinutes,
    staleAfter: new Date(nowMs + staleMinutes * MINUTE_MS).toISOString(),
    expiresAt: new Date(nowMs + ttlHours * HOUR_MS).toISOString(),
    accessExpiresAt:
      typeof tokenExpSeconds === 'number'
        ? new Date(tokenExpSeconds * 1000).toISOString()
        : null,
  };
}

export interface OfflineCacheClient {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  address: string | null;
  buildingNumber: string | null;
  apartmentNumber: string | null;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  carePlanLabels: unknown;
  lastUpdatedAt: string | null;
}

export interface OfflineCachePlan {
  id: string;
  name: string;
  scope: string;
  clientIds: string[];
  sourceType: string;
  status: string;
  version: number;
  /** Server-verified as the current approved plan at `verifiedAt`. */
  isCurrentApproved: true;
  verifiedAt: string;
  template: { id: string; name: string } | null;
  formSubmission: {
    id: string;
    data: Record<string, unknown> | null;
    templateVersion: number | null;
  } | null;
  file: { id: string; originalFilename: string | null } | null;
  lastUpdatedAt: string | null;
}

export interface OfflineCachePayload {
  userId: string;
  orgId: string;
  generatedAt: string;
  clients: OfflineCacheClient[];
  emergencyPlans: OfflineCachePlan[];
}

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

@Injectable()
export class OfflineCacheService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly emergencyPlanService: EmergencyPlanService,
    private readonly authSessionService: AuthSessionService,
  ) {}

  /**
   * Per-session key the device keeps in secure storage (Keychain/Keystore)
   * to decrypt the snapshot. Refused for revoked, expired or inactive sessions.
   */
  async getCacheKey(user: AuthTokenPayload, now = new Date()) {
    const ctx = await this.assertOfflineAccess(user, now);
    return successResponse(
      {
        alg: OFFLINE_CACHE_CIPHER,
        keyId: offlineCacheKeyId(ctx),
        key: deriveOfflineCacheKey(ctx).toString('base64'),
        ...buildOfflineCacheFreshness(now, user.exp),
      },
      'Offline cache key issued',
    );
  }

  /**
   * Authoritative, encrypted snapshot of the clients assigned to this DSP and
   * their current approved emergency plans. The device must replace its whole
   * cache with it: anything not in the snapshot (unassigned clients, changed
   * or withdrawn plans) must be dropped.
   */
  async getSnapshot(user: AuthTokenPayload, now = new Date()) {
    const ctx = await this.assertOfflineAccess(user, now);
    const payload = await this.buildPayload(ctx, now);
    const keyId = offlineCacheKeyId(ctx);
    const envelope: OfflineCacheEnvelope = encryptOfflineCachePayload(
      payload,
      deriveOfflineCacheKey(ctx),
      keyId,
    );

    return successResponse(
      {
        ...buildOfflineCacheFreshness(now, user.exp),
        keyId,
        replaceExisting: true,
        counts: {
          clients: payload.clients.length,
          emergencyPlans: payload.emergencyPlans.length,
        },
        lastUpdatedAt: this.latestUpdate(payload),
        envelope,
      },
      'Offline cache snapshot generated',
    );
  }

  async buildPayload(
    ctx: OfflineCacheKeyContext,
    now: Date,
  ): Promise<OfflineCachePayload> {
    const assignments = await this.caregiverPatientRepo.find({
      where: { userId: ctx.userId, deletedAt: IsNull() },
      select: ['clientId'],
    });
    const assignedIds = Array.from(
      new Set(assignments.map((row) => row.clientId).filter(Boolean)),
    );

    const patients = assignedIds.length
      ? await this.patientRepo.find({
          where: { id: In(assignedIds), orgId: ctx.orgId },
          select: [
            'id',
            'orgId',
            'firstName',
            'lastName',
            'phone',
            'address',
            'buildingNumber',
            'apartmentNumber',
            'primaryContactName',
            'primaryContactPhone',
            'carePlanLabels',
            'updatedAt',
          ],
        })
      : [];

    // Defence in depth: never emit a client outside the DSP's assignments/org.
    const assignedSet = new Set(assignedIds);
    const clients = patients
      .filter((p) => assignedSet.has(p.id) && p.orgId === ctx.orgId)
      .map(
        (p): OfflineCacheClient => ({
          id: p.id,
          firstName: p.firstName ?? null,
          lastName: p.lastName ?? null,
          phone: p.phone ?? null,
          address: p.address ?? null,
          buildingNumber: p.buildingNumber ?? null,
          apartmentNumber: p.apartmentNumber ?? null,
          primaryContactName: p.primaryContactName ?? null,
          primaryContactPhone: p.primaryContactPhone ?? null,
          carePlanLabels: p.carePlanLabels ?? null,
          lastUpdatedAt: toIso(p.updatedAt),
        }),
      );
    const clientIds = clients.map((c) => c.id);

    const plans = await this.emergencyPlanService.findCurrentPlansForClients(
      ctx.orgId,
      clientIds,
    );

    const verifiedAt = now.toISOString();
    const clientIdSet = new Set(clientIds);
    const emergencyPlans = plans
      .filter((plan) => plan.orgId === ctx.orgId && isCurrentEmergencyPlan(plan))
      .map((plan) => this.toCachePlan(plan, clientIdSet, verifiedAt));

    return {
      userId: ctx.userId,
      orgId: ctx.orgId,
      generatedAt: verifiedAt,
      clients,
      emergencyPlans,
    };
  }

  private toCachePlan(
    plan: EmergencyPlan,
    visibleClientIds: Set<string>,
    verifiedAt: string,
  ): OfflineCachePlan {
    return {
      id: plan.id,
      name: plan.name,
      scope: plan.scope,
      // Only expose assignments to clients this DSP may see.
      clientIds: (plan.clientIds ?? []).filter((id) =>
        visibleClientIds.has(id),
      ),
      sourceType: plan.sourceType,
      status: plan.status,
      version: plan.version ?? 1,
      isCurrentApproved: true,
      verifiedAt,
      template: plan.template
        ? { id: plan.template.id, name: plan.template.name }
        : null,
      formSubmission: plan.formSubmission
        ? {
            id: plan.formSubmission.id,
            data:
              (plan.formSubmission.data as Record<string, unknown> | null) ??
              null,
            templateVersion:
              plan.formSubmission.templateVersion?.version ?? null,
          }
        : null,
      file: plan.file
        ? {
            id: plan.file.id,
            originalFilename: plan.file.originalFilename ?? null,
          }
        : null,
      lastUpdatedAt: toIso(plan.updatedAt),
    };
  }

  private latestUpdate(payload: OfflineCachePayload): string | null {
    const all = [
      ...payload.clients.map((c) => c.lastUpdatedAt),
      ...payload.emergencyPlans.map((p) => p.lastUpdatedAt),
    ].filter((v): v is string => Boolean(v));
    if (!all.length) return null;
    return all.reduce((max, v) => (v > max ? v : max));
  }

  /**
   * Offline access rules:
   * - DSP role only (a DSP caches only their own assigned clients);
   * - session must carry org + login_key and not be expired or revoked (logout);
   * - user must still exist and be active.
   */
  async assertOfflineAccess(
    user: AuthTokenPayload,
    now = new Date(),
  ): Promise<OfflineCacheKeyContext> {
    if (!user?.id || !user.org_id) {
      throw new UnauthorizedException('Invalid session');
    }
    if (user.role !== (Roles.DSP as string)) {
      throw new ForbiddenException(
        'Offline client cache is only available to DSPs',
      );
    }
    if (!user.login_key) {
      throw new UnauthorizedException(
        'Sign in again to enable the offline client cache',
      );
    }
    if (typeof user.exp === 'number' && user.exp * 1000 <= now.getTime()) {
      throw new UnauthorizedException('Access has expired');
    }

    await this.authSessionService.assertSessionActive(user.login_key);

    const account = await this.userRepo.findOne({
      where: { id: user.id },
      select: ['id', 'status'],
    });
    if (!account) {
      throw new UnauthorizedException('User not found or has been removed');
    }
    if (account.status === UserStatus.INACTIVE) {
      throw new UnauthorizedException('Account is inactive');
    }

    return { userId: user.id, orgId: user.org_id, loginKey: user.login_key };
  }
}
