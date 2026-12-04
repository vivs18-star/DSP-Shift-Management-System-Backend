import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { In, Repository } from 'typeorm';
import { isFamilyPortalRole, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  EmergencyPlan,
  EmergencyPlanScope,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { isUnityAdminClientName } from '@modules/patient/unity-admin-client';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  OFFLINE_BUNDLE_SCHEMA_VERSION,
  resolveOfflineBundleTtlSeconds,
} from './offline.constants';

export type OfflineClientDto = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  address: string | null;
  buildingNumber: string | null;
  apartmentNumber: string | null;
  county: string | null;
  status: string | null;
  medicationSupportRequired: boolean;
  emergencyPlanIds: string[];
  updatedAt: string | null;
};

export type OfflineEmergencyPlanDto = {
  id: string;
  name: string;
  scope: EmergencyPlanScope;
  clientIds: string[];
  sourceType: string;
  template: { id: string; name: string } | null;
  formSubmission: {
    id: string;
    data: unknown;
    templateVersion: { schema: unknown; version: unknown } | null;
  } | null;
  /** Document plans are referenced by id only — fetch a signed URL when online. */
  document: {
    fileId: string;
    originalFilename: string | null;
    mimeType: string | null;
  } | null;
  updatedAt: string | null;
};

export type OfflineCachePolicyDto = {
  encryptAtRest: true;
  purgeOnLogout: true;
  purgeOnExpiry: true;
  purgeOnAuthFailure: true;
  documentsByReferenceOnly: true;
};

export type OfflineBundleDto = {
  schemaVersion: number;
  generatedAt: string;
  expiresAt: string;
  ttlSeconds: number;
  /** Content hash — unchanged hash means the device copy is current. */
  version: string;
  user: { id: string; orgId: string; role: string };
  clients: OfflineClientDto[];
  emergencyPlans: OfflineEmergencyPlanDto[];
  cachePolicy: OfflineCachePolicyDto;
};

const OFFLINE_ROLES: readonly string[] = [
  Roles.DSP,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
];

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/**
 * Builds the compact, role-scoped snapshot the mobile app caches for offline
 * use: the caller's assigned clients and the emergency plans that apply to
 * them. Nothing outside the caller's assignments or organization is included.
 */
@Injectable()
export class OfflineService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    @InjectRepository(ResponsiblePartyPatient)
    private readonly responsiblePartyPatientRepo: Repository<ResponsiblePartyPatient>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(EmergencyPlan)
    private readonly planRepo: Repository<EmergencyPlan>,
    private readonly configService: ConfigService,
  ) {}

  getTtlSeconds(): number {
    return resolveOfflineBundleTtlSeconds(
      this.configService.get<string | number>('offline.bundleTtlSeconds'),
    );
  }

  async getBundle(
    user: AuthTokenPayload,
    now: Date = new Date(),
  ): Promise<{ data: OfflineBundleDto; message: string }> {
    const { userId, orgId, roleSlug } = await this.resolveCaller(user);

    const assignedIds = await this.getAssignedClientIds(userId, roleSlug);
    const patients = assignedIds.length
      ? await this.patientRepo.find({
          where: { id: In(assignedIds), orgId },
          order: { lastName: 'ASC', firstName: 'ASC' },
        })
      : [];
    const clients = patients.filter(
      (patient) => !isUnityAdminClientName(patient.firstName, patient.lastName),
    );
    const clientIds = clients.map((client) => client.id);

    const plans = clientIds.length
      ? await this.findPlansForClients(orgId, clientIds)
      : [];
    const clientIdSet = new Set(clientIds);

    const emergencyPlans: OfflineEmergencyPlanDto[] = plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      scope: plan.scope,
      // Never leak other (unassigned) client ids to the device.
      clientIds: (plan.clientIds ?? []).filter((id) => clientIdSet.has(id)),
      sourceType: plan.sourceType,
      template: plan.template
        ? { id: plan.template.id, name: plan.template.name }
        : null,
      formSubmission: plan.formSubmission
        ? {
            id: plan.formSubmission.id,
            data: plan.formSubmission.data,
            templateVersion: plan.formSubmission.templateVersion
              ? {
                  schema: plan.formSubmission.templateVersion.schema,
                  version: plan.formSubmission.templateVersion.version,
                }
              : null,
          }
        : null,
      document: plan.fileId
        ? {
            fileId: plan.fileId,
            originalFilename: plan.file?.originalFilename ?? null,
            mimeType: plan.file?.mimeType ?? null,
          }
        : null,
      updatedAt: toIso(plan.updatedAt),
    }));

    const offlineClients: OfflineClientDto[] = clients.map((client) => ({
      id: client.id,
      firstName: client.firstName ?? null,
      lastName: client.lastName ?? null,
      phone: client.phone ?? null,
      primaryContactName: client.primaryContactName ?? null,
      primaryContactPhone: client.primaryContactPhone ?? null,
      address: client.address ?? null,
      buildingNumber: client.buildingNumber ?? null,
      apartmentNumber: client.apartmentNumber ?? null,
      county: client.county ?? null,
      status: client.status ?? null,
      medicationSupportRequired: Boolean(client.medicationSupportRequired),
      emergencyPlanIds: emergencyPlans
        .filter(
          (plan) =>
            plan.scope === EmergencyPlanScope.GLOBAL ||
            plan.clientIds.includes(client.id),
        )
        .map((plan) => plan.id),
      updatedAt: toIso(client.updatedAt),
    }));

    const ttlSeconds = this.getTtlSeconds();
    const version = createHash('sha256')
      .update(
        JSON.stringify({
          schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
          clients: offlineClients,
          emergencyPlans,
        }),
      )
      .digest('hex');

    const bundle: OfflineBundleDto = {
      schemaVersion: OFFLINE_BUNDLE_SCHEMA_VERSION,
      generatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
      ttlSeconds,
      version,
      user: { id: userId, orgId, role: roleSlug },
      clients: offlineClients,
      emergencyPlans,
      cachePolicy: {
        encryptAtRest: true,
        purgeOnLogout: true,
        purgeOnExpiry: true,
        purgeOnAuthFailure: true,
        documentsByReferenceOnly: true,
      },
    };

    return successResponse(bundle, 'Offline bundle generated');
  }

  private async resolveCaller(user: AuthTokenPayload): Promise<{
    userId: string;
    orgId: string;
    roleSlug: string;
  }> {
    if (!user?.id) {
      throw new ForbiddenException('User not found');
    }
    if (!user.org_id) {
      throw new ForbiddenException('Organization not found');
    }
    // Role from the DB, not the token, so a demoted user stops receiving PHI.
    const dbUser = await this.userRepo.findOne({
      where: { id: user.id },
      relations: ['role'],
    });
    const roleSlug = dbUser?.role?.slug?.trim().toUpperCase();
    if (!roleSlug || !OFFLINE_ROLES.includes(roleSlug)) {
      throw new ForbiddenException(
        'Offline data is available to DSP and Family users only',
      );
    }
    return { userId: user.id, orgId: user.org_id, roleSlug };
  }

  private async getAssignedClientIds(
    userId: string,
    roleSlug: string,
  ): Promise<string[]> {
    if (roleSlug === Roles.RESPONSIBLE_PARTY) {
      const links = await this.responsiblePartyPatientRepo.find({
        where: { userId },
      });
      return Array.from(new Set(links.map((link) => link.clientId)));
    }
    if (roleSlug === Roles.DSP || isFamilyPortalRole(roleSlug)) {
      const links = await this.caregiverPatientRepo.find({
        where: { userId },
      });
      return Array.from(new Set(links.map((link) => link.clientId)));
    }
    return [];
  }

  private findPlansForClients(
    orgId: string,
    clientIds: string[],
  ): Promise<EmergencyPlan[]> {
    return this.planRepo
      .createQueryBuilder('plan')
      .leftJoinAndSelect('plan.template', 'template')
      .leftJoinAndSelect('plan.formSubmission', 'formSubmission')
      .leftJoinAndSelect('formSubmission.templateVersion', 'templateVersion')
      .leftJoinAndSelect('plan.file', 'file')
      .where('plan.org_id = :orgId', { orgId })
      .andWhere('plan.deleted_at IS NULL')
      .andWhere(
        '(plan.scope = :globalScope OR plan.client_ids && CAST(:clientIds AS uuid[]))',
        { globalScope: EmergencyPlanScope.GLOBAL, clientIds },
      )
      .orderBy('plan.name', 'ASC')
      .getMany();
  }
}
