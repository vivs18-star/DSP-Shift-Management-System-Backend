import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import {
  CreatePatientChecklistItemDto,
  ReplacePatientChecklistDto,
  UpdatePatientChecklistItemDto,
} from './dto/patient-checklist.dto';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  CarePlanFrequencyKind,
  CarePlanDocumentLinkType,
  CarePlanLabelItem,
  Patient,
  PatientSafeZone,
} from './entities/patient.entity';
import {
  applyLegacyCarePlanTiming,
  normalizeCarePlanTiming,
  validateCarePlanTiming,
} from './care-plan-timing.util';
import { PATIENT_LIST_SORT_COLUMNS } from '@common/constants/list-sort.constants';
import {
  resolveListSortColumn,
  resolveListSortOrder,
} from '@common/dto/list-sort-query.helpers';
import { MAX_PATIENT_SAFE_ZONES } from '@common/constants/geofence.constants';
import { randomUUID } from 'crypto';
import { isUUID } from 'class-validator';
import {
  Brackets,
  DataSource,
  Repository,
  In,
  IsNull,
  UpdateResult,
} from 'typeorm';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { Visit } from '@modules/visit/entities/visit.entity';
import { softRemoveCaregiverLinksForPatient } from '@modules/caregiver-patient/caregiver-patient.soft-remove';
import { softRemoveCcpByPatientId } from '@modules/care-coordinator/care-coordinator-patient.soft-remove';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { softRemoveResponsiblePartyLinksForPatient } from '@modules/responsible-party-patient/responsible-party-patient.soft-remove';
import { successResponse } from '@common/utils';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { User } from '@modules/user/entities/user.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { RbacModule, Roles, UserRoleSlugs } from '@common/constants';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { TriggerType } from '@modules/workflow/types';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { FilesService } from '@modules/files/files.service';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { FormEntityScope } from '@modules/form-template/entities/form-template.entity';
import { normalizePhone } from '@helper/commonHelper';

function assertLivingWithDspsAssigned(
  dspIds: string[],
  livingWithDspIds: string[],
) {
  const assigned = new Set(dspIds);
  const outsideAssignment = livingWithDspIds.filter((id) => !assigned.has(id));
  if (outsideAssignment.length > 0) {
    throw new BadRequestException(
      'DSPs living with the client must be assigned to this client',
    );
  }
}

export const CLIENT_PHONE_DUPLICATE_MESSAGE =
  'This phone number is already assigned to another client';

const RISK_PLAN_CATEGORY_NAME = 'Risk Plan';
const CARE_PLAN_CATEGORY_NAME = 'Care Plan';

export type PatientRiskPlanFileRow = {
  id: string;
  originalFilename: string;
  byteSize: number;
  mimeType: string | null;
  documentType: string | null;
  clientFileTypeId: string | null;
  expiresAt: string | null;
  versionLabel: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Same shape as risk-plan rows; used for uploaded Care Plan documents. */
export type PatientCarePlanDocumentFileRow = PatientRiskPlanFileRow;
import { PatientHoursService } from './patient-hours.service';
import { resolveProfileHoursChange } from './profile-hours-save.util';
import { PatientMilesService } from './patient-miles.service';
import { ShiftScheduleService } from '@modules/shift-schedule/shift-schedule.service';
import { ClientCareChangeService } from '@modules/client-care-change/client-care-change.service';
import {
  SystemConfig,
  SystemConfigCategory,
} from '@modules/system-config/entities/system-config.entity';
import { findNonAssignableCarePlanLabels } from './care-plan-label-hierarchy.util';
import {
  assertChecklistChangeReason,
  buildChecklistChanges,
  type ChecklistItemChange,
  type ChecklistItemHint,
} from './client-checklist-change.util';
import { ClientChecklistChangeLog } from './entities/client-checklist-change-log.entity';
import { AuditLog } from '@modules/audit-logs/entities/audit-log.entity';

/**
 * Pulls the per-item audit hints (`changeSource`, `aiOriginal`) off the raw
 * request items, keyed by the id each item has after normalization. The hints
 * are never persisted on the checklist itself.
 */
function buildChecklistHints(
  rawLabels: unknown,
  normalized: CarePlanLabelItem[] | null | undefined,
): Map<string, ChecklistItemHint> {
  const hints = new Map<string, ChecklistItemHint>();
  if (!Array.isArray(rawLabels) || !normalized) return hints;
  rawLabels.forEach((raw: unknown, index) => {
    const item = normalized[index];
    if (!item || !raw || typeof raw !== 'object') return;
    const { changeSource, aiOriginal } = raw as {
      changeSource?: unknown;
      aiOriginal?: unknown;
    };
    const hint: ChecklistItemHint = {};
    if (changeSource === 'ai_suggestion' || changeSource === 'previous_value') {
      hint.source = changeSource;
    }
    if (aiOriginal && typeof aiOriginal === 'object') {
      hint.aiOriginal = aiOriginal as ChecklistItemHint['aiOriginal'];
    }
    if (hint.source || hint.aiOriginal) hints.set(item.id, hint);
  });
  return hints;
}

/** Entity property names only — relations (e.g. caregiverPatients) must not be passed to .select(). */
const PATIENT_SCALAR_FIELDS = new Set([
  'id',
  'orgId',
  'firstName',
  'lastName',
  'phone',
  'primaryContactName',
  'primaryContactPhone',
  'profileImageFileId',
  'address',
  'buildingNumber',
  'apartmentNumber',
  'county',
  'school',
  'notes',
  'status',
  'evvException',
  'mileageAllowed',
  'medicationSupportRequired',
  'allowTwoToOneCare',
  'allowThreeToOneCare',
  'carePlanLabels',
  'carePlanCustomOptions',
  'availableHours',
  'dateOfService',
  'monthlyHoursAllocation',
  'availableMiles',
  'monthlyMilesAllocation',
  'lastHoursResetAt',
  'lastCallAt',
  'createdAt',
  'updatedAt',
  'createdBy',
  'updatedBy',
  'deletedBy',
]);

const SNAKE_CASE_TO_PROPERTY: Record<string, string> = {
  first_name: 'firstName',
  last_name: 'lastName',
  org_id: 'orgId',
  primary_contact_name: 'primaryContactName',
  primary_contact_phone: 'primaryContactPhone',
  profile_image_file_id: 'profileImageFileId',
  building_number: 'buildingNumber',
  apartment_number: 'apartmentNumber',
  evv_exception: 'evvException',
  mileage_allowed: 'mileageAllowed',
  medication_support_required: 'medicationSupportRequired',
  allow_two_to_one_care: 'allowTwoToOneCare',
  allow_three_to_one_care: 'allowThreeToOneCare',
  care_plan_labels: 'carePlanLabels',
  care_plan_custom_options: 'carePlanCustomOptions',
  available_hours: 'availableHours',
  date_of_service: 'dateOfService',
  monthly_hours_allocation: 'monthlyHoursAllocation',
  available_miles: 'availableMiles',
  monthly_miles_allocation: 'monthlyMilesAllocation',
  last_hours_reset_at: 'lastHoursResetAt',
  last_call_at: 'lastCallAt',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  created_by: 'createdBy',
  updated_by: 'updatedBy',
  deleted_by: 'deletedBy',
};

const defaultPatientSelectFields = [
  'id',
  'firstName',
  'lastName',
  'phone',
  'primaryContactName',
  'primaryContactPhone',
  'profileImageFileId',
  'notes',
  'address',
  'buildingNumber',
  'apartmentNumber',
  'county',
  'school',
  'status',
  'evvException',
  'mileageAllowed',
  'medicationSupportRequired',
  'allowTwoToOneCare',
  'allowThreeToOneCare',
  'carePlanLabels',
  'carePlanCustomOptions',
  'availableHours',
  'dateOfService',
  'monthlyHoursAllocation',
  'availableMiles',
  'monthlyMilesAllocation',
];

const PATIENT_FIELD_UPDATE_FIELDS = [
  'firstName',
  'lastName',
  'status',
  'phone',
  'primaryContactName',
  'primaryContactPhone',
  'profileImageFileId',
  'address',
  'buildingNumber',
  'apartmentNumber',
  'county',
  'school',
  'notes',
  'evvException',
  'mileageAllowed',
  'medicationSupportRequired',
  'allowTwoToOneCare',
  'allowThreeToOneCare',
  'carePlanLabels',
  'carePlanCustomOptions',
  'safeZones',
  'availableHours',
  'dateOfService',
  'monthlyHoursAllocation',
  'availableMiles',
  'monthlyMilesAllocation',
  'assignedDspId',
  'assignedCareCoordinatorId',
];

function normalizePatientListSelectField(raw: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (PATIENT_SCALAR_FIELDS.has(trimmed)) return trimmed;
  const mapped = SNAKE_CASE_TO_PROPERTY[trimmed];
  if (mapped && PATIENT_SCALAR_FIELDS.has(mapped)) return mapped;
  return null;
}

function normalizeWorkflowCompareValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

/**
 * Normalizes legacy `string[]` care plan labels into the typed object format.
 */
function normalizeOptionalHelpText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

function normalizeCarePlanLabels(raw: unknown): CarePlanLabelItem[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length === 0) return [];
  return raw.map((item: unknown) => {
    if (typeof item === 'string') {
      return {
        id: randomUUID(),
        label: item,
        actionable: false,
        frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
        commentRequired: false,
      };
    }
    if (item && typeof item === 'object' && 'label' in item) {
      // Rows saved before structured timing may still carry only the
      // free-text `frequency`; derive the structured kind from it on read.
      const o = applyLegacyCarePlanTiming(item as Partial<CarePlanLabelItem>);
      const timing = normalizeCarePlanTiming({
        frequencyKind: o.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT,
        intervalHours: o.intervalHours,
        timesPerDay: o.timesPerDay,
        intervalDays: o.intervalDays,
        dayOfWeek: o.dayOfWeek,
      });
      // Unknown kinds are kept as-is so validation can reject them.
      const frequencyKind =
        o.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT;
      return {
        id: o.id ?? randomUUID(),
        label: String(o.label ?? ''),
        actionable: o.actionable ?? false,
        frequencyKind,
        intervalHours: timing.intervalHours ?? undefined,
        timesPerDay: timing.timesPerDay ?? undefined,
        intervalDays: timing.intervalDays ?? undefined,
        dayOfWeek: timing.dayOfWeek ?? undefined,
        commentRequired: o.commentRequired ?? o.noteRequired ?? false,
        noteRequired: o.noteRequired ?? o.commentRequired ?? false,
        timeRequired: o.timeRequired ?? false,
        commentHelpText: normalizeOptionalHelpText(o.commentHelpText),
        timeHelpText: normalizeOptionalHelpText(o.timeHelpText),
        category: o.category ?? 'CHECKLIST',
        categoryColor: o.categoryColor ?? null,
        // Free-text timing (`frequency`) is intentionally dropped: only the
        // structured frequencyKind and its parameters drive execution.
        documentLink: o.documentLink ?? undefined,
      };
    }
    return {
      id: randomUUID(),
      label: String(item),
      actionable: false,
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
      commentRequired: false,
    };
  });
}

function normalizeSafeZones(raw: unknown): PatientSafeZone[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_PATIENT_SAFE_ZONES) {
    throw new BadRequestException(
      `A client can have at most ${MAX_PATIENT_SAFE_ZONES} safe zones.`,
    );
  }

  return raw.map((item: unknown, index: number) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException(`Safe zone ${index + 1} is invalid.`);
    }
    const zone = item as Partial<PatientSafeZone>;
    const label = String(zone.label ?? '').trim();
    const address = String(zone.address ?? '').trim();
    const latitude = Number(zone.latitude);
    const longitude = Number(zone.longitude);
    if (!label) {
      throw new BadRequestException(`Safe zone ${index + 1} needs a label.`);
    }
    if (!address) {
      throw new BadRequestException(`Safe zone ${index + 1} needs an address.`);
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new BadRequestException(
        `Safe zone "${label}" needs a map location.`,
      );
    }
    return {
      id: zone.id && String(zone.id).trim() ? String(zone.id) : randomUUID(),
      label,
      address,
      latitude,
      longitude,
    };
  });
}

function validateCarePlanLabelFields(items: CarePlanLabelItem[] | null) {
  if (!items) return;
  for (const item of items) {
    const timingError = validateCarePlanTiming(item);
    if (timingError) {
      throw new BadRequestException(
        `Care plan item "${item.label}" ${timingError}`,
      );
    }

    const link = item.documentLink;
    if (!link) continue;

    if (link.type === CarePlanDocumentLinkType.RISK_PLAN) {
      if (!link.fileId) {
        throw new BadRequestException(
          `Care plan item "${item.label}" risk plan link requires fileId.`,
        );
      }
      if (!link.anchor?.page || !link.anchor?.rect) {
        throw new BadRequestException(
          `Care plan item "${item.label}" risk plan link requires a PDF highlight anchor.`,
        );
      }
    } else if (link.type === CarePlanDocumentLinkType.CARE_PLAN) {
      const hasPdfLink = Boolean(link.fileId);
      const hasFormLink = Boolean(link.formSubmissionId);
      if (hasPdfLink) {
        if (!link.anchor?.page || !link.anchor?.rect) {
          throw new BadRequestException(
            `Care plan item "${item.label}" care plan PDF link requires a PDF highlight anchor.`,
          );
        }
      } else if (hasFormLink) {
        if (!link.formFieldId?.trim()) {
          throw new BadRequestException(
            `Care plan item "${item.label}" care plan link requires formFieldId.`,
          );
        }
      } else {
        throw new BadRequestException(
          `Care plan item "${item.label}" care plan link requires a PDF file or form submission.`,
        );
      }
    }
  }
}

function buildChangedFields(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
  fields: string[],
): Record<string, { oldValue: unknown; newValue: unknown }> {
  return fields.reduce<
    Record<string, { oldValue: unknown; newValue: unknown }>
  >((acc, field) => {
    const oldValue = normalizeWorkflowCompareValue(previous[field]);
    const newValue = normalizeWorkflowCompareValue(current[field]);
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      acc[field] = { oldValue, newValue };
    }
    return acc;
  }, {});
}

@Injectable()
export class PatientService {
  private readonly logger = new Logger(PatientService.name);

  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
    @InjectRepository(ResponsiblePartyPatient)
    private readonly responsiblePartyPatientRepository: Repository<ResponsiblePartyPatient>,
    @InjectRepository(CareCoordinatorPatient)
    private readonly careCoordinatorPatientRepository: Repository<CareCoordinatorPatient>,
    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepository: Repository<CareCoordinator>,
    @InjectRepository(ClientFileType)
    private readonly clientFileTypeRepository: Repository<ClientFileType>,
    @InjectRepository(SystemConfig)
    private readonly systemConfigRepository: Repository<SystemConfig>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly filesService: FilesService,
    private readonly patientHoursService: PatientHoursService,
    private readonly patientMilesService: PatientMilesService,
    private readonly shiftScheduleService: ShiftScheduleService,
    private readonly clientCareChangeService: ClientCareChangeService,
  ) {}

  /**
   * Catalog parents that still have sub-items are headers only — drop them from
   * actionable checklist labels (also cleans legacy client rows on save).
   */
  private async sanitizeCarePlanLabelsAgainstHierarchy(
    orgId: string,
    labels: CarePlanLabelItem[],
  ): Promise<CarePlanLabelItem[]> {
    const options = await this.systemConfigRepository.find({
      where: {
        orgId,
        category: SystemConfigCategory.CARE_PLAN_OPTION,
        isActive: true,
      },
      select: ['id', 'label', 'metadata'],
    });
    const blocked = new Set(
      findNonAssignableCarePlanLabels(labels, options).map((label) =>
        label.trim().toLowerCase(),
      ),
    );
    if (blocked.size === 0) return labels;
    return labels.filter(
      (item) =>
        item.actionable === false ||
        !blocked.has(
          String(item.label ?? '')
            .trim()
            .toLowerCase(),
        ),
    );
  }

  private async assertOrgResponsiblePartyIds(
    orgId: string,
    responsiblePartyIds: string[],
  ): Promise<void> {
    if (!responsiblePartyIds.length) return;

    const uniqueIds = [...new Set(responsiblePartyIds)];
    const rows = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.role', 'role')
      .innerJoin('user.userOrgs', 'userOrg')
      .where('user.id IN (:...ids)', { ids: uniqueIds })
      .andWhere('user.deletedAt IS NULL')
      .andWhere('role.slug = :slug', { slug: Roles.RESPONSIBLE_PARTY })
      .andWhere('userOrg.orgId = :orgId', { orgId })
      .select(['user.id'])
      .getMany();

    if (rows.length !== uniqueIds.length) {
      throw new BadRequestException(
        'One or more Designated Representatives were not found in this organization',
      );
    }
  }

  private async syncResponsiblePartyAssignments(
    patientId: string,
    orgId: string,
    responsiblePartyIds: string[],
    accessToSensitiveInformation: boolean,
    actorUserId?: string | null,
  ): Promise<void> {
    await this.assertOrgResponsiblePartyIds(orgId, responsiblePartyIds);

    await softRemoveResponsiblePartyLinksForPatient(
      this.responsiblePartyPatientRepository,
      patientId,
      actorUserId ?? null,
    );

    if (!responsiblePartyIds.length) return;

    await this.responsiblePartyPatientRepository.save(
      responsiblePartyIds.map((userId) => ({
        clientId: patientId,
        userId,
        accessToSensitiveInformation,
      })),
    );
  }

  private async assertCanAccessClientRiskPlans(
    patientId: string,
    orgId: string,
    user: AuthTokenPayload,
  ): Promise<void> {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
      select: ['id'],
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }

    if (user.role === UserRoleSlugs[Roles.DSP]) {
      const assignment = await this.caregiverPatientRepository.findOne({
        where: {
          clientId: patientId,
          userId: user.id,
          deletedAt: IsNull(),
        },
      });
      if (!assignment) {
        throw new NotFoundException('Patient not found');
      }
    }
  }

  private async assertValidPatientProfileImage(
    patientId: string,
    orgId: string,
    fileId: string | null | undefined,
  ): Promise<void> {
    if (fileId === undefined || fileId === null) return;

    const record = await this.filesService.findOneForOrg(fileId, orgId);
    if (
      record.relatedEntityType !== FileRelatedEntityType.PATIENT ||
      record.relatedEntityId !== patientId
    ) {
      throw new BadRequestException(
        'Profile image must be a file attached to this client',
      );
    }

    if (!record.mimeType?.startsWith('image/')) {
      throw new BadRequestException('Profile image must be an image file');
    }
  }

  async findProfileImageFileForDownload(
    patientId: string,
    user: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);

    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
      select: ['id', 'profileImageFileId'],
    });
    if (!patient?.profileImageFileId) {
      throw new NotFoundException('Profile image not found');
    }

    const record = await this.filesService.findOneForOrg(
      patient.profileImageFileId,
      orgId,
    );
    if (
      record.relatedEntityType !== FileRelatedEntityType.PATIENT ||
      record.relatedEntityId !== patientId
    ) {
      throw new NotFoundException('Profile image not found');
    }
    if (!record.mimeType?.startsWith('image/')) {
      throw new NotFoundException('Profile image not found');
    }

    return record;
  }

  private async resolveClientFileTypeIdByName(
    orgId: string,
    categoryName: string,
  ): Promise<string | null> {
    const row = await this.clientFileTypeRepository
      .createQueryBuilder('cft')
      .where('cft.org_id = :orgId', { orgId })
      .andWhere('LOWER(cft.name) = LOWER(:name)', {
        name: categoryName,
      })
      .andWhere('cft.deleted_at IS NULL')
      .andWhere('cft.is_active = true')
      .getOne();
    return row?.id ?? null;
  }

  private async resolveRiskPlanTypeId(orgId: string): Promise<string | null> {
    return this.resolveClientFileTypeIdByName(orgId, RISK_PLAN_CATEGORY_NAME);
  }

  private async resolveCarePlanTypeId(orgId: string): Promise<string | null> {
    return this.resolveClientFileTypeIdByName(orgId, CARE_PLAN_CATEGORY_NAME);
  }

  private isCategoryFile(
    file: FileRecord,
    typeId: string | null,
    categoryName: string,
  ): boolean {
    if (typeId && file.clientFileTypeId === typeId) {
      return true;
    }
    return (
      (file.documentType ?? '').trim().toLowerCase() ===
      categoryName.toLowerCase()
    );
  }

  private isRiskPlanFile(
    file: FileRecord,
    riskPlanTypeId: string | null,
  ): boolean {
    return this.isCategoryFile(file, riskPlanTypeId, RISK_PLAN_CATEGORY_NAME);
  }

  /**
   * Care plan items use RISK_PLAN links for PDF evidence from ISP and other
   * non–Care Plan client files (see checklist generator). Care Plan PDFs must
   * use CARE_PLAN links instead.
   */
  private isRiskPlanDocumentLinkSourceFile(
    file: FileRecord,
    riskPlanTypeId: string | null,
    carePlanTypeId: string | null,
  ): boolean {
    if (this.isRiskPlanFile(file, riskPlanTypeId)) {
      return true;
    }
    if (this.isCarePlanDocumentFile(file, carePlanTypeId)) {
      return false;
    }
    return true;
  }

  private isCarePlanDocumentFile(
    file: FileRecord,
    carePlanTypeId: string | null,
  ): boolean {
    return this.isCategoryFile(file, carePlanTypeId, CARE_PLAN_CATEGORY_NAME);
  }

  private async validateCarePlanDocumentLinks(
    patientId: string | undefined,
    orgId: string,
    items: CarePlanLabelItem[],
  ): Promise<void> {
    const riskPlanTypeId = await this.resolveRiskPlanTypeId(orgId);
    const carePlanTypeId = await this.resolveCarePlanTypeId(orgId);

    for (const item of items) {
      const link = item.documentLink;
      if (!link) continue;

      if (link.type === CarePlanDocumentLinkType.RISK_PLAN) {
        const file = await this.filesService.findOneForOrg(link.fileId!, orgId);
        if (
          file.relatedEntityType !== FileRelatedEntityType.PATIENT ||
          (patientId && file.relatedEntityId !== patientId)
        ) {
          throw new BadRequestException(
            `Risk plan file for "${item.label}" is not attached to this client.`,
          );
        }
        if (
          !this.isRiskPlanDocumentLinkSourceFile(
            file,
            riskPlanTypeId,
            carePlanTypeId,
          )
        ) {
          throw new BadRequestException(
            `File for "${item.label}" is not a risk plan document.`,
          );
        }
      } else if (link.type === CarePlanDocumentLinkType.CARE_PLAN) {
        if (link.fileId) {
          const file = await this.filesService.findOneForOrg(
            link.fileId,
            orgId,
          );
          if (
            file.relatedEntityType !== FileRelatedEntityType.PATIENT ||
            (patientId && file.relatedEntityId !== patientId)
          ) {
            throw new BadRequestException(
              `Care plan file for "${item.label}" is not attached to this client.`,
            );
          }
          if (!this.isCarePlanDocumentFile(file, carePlanTypeId)) {
            throw new BadRequestException(
              `File for "${item.label}" is not a care plan document.`,
            );
          }
        } else if (link.formSubmissionId) {
          const submission = await this.dataSource
            .getRepository(FormSubmission)
            .findOne({
              where: { id: link.formSubmissionId, orgId },
              select: ['id', 'entityType', 'entityId'],
            });
          if (
            !submission ||
            submission.entityType !== FormEntityScope.CLIENT ||
            (patientId && submission.entityId !== patientId)
          ) {
            throw new BadRequestException(
              `Care plan submission for "${item.label}" is not attached to this client.`,
            );
          }
        }
      }
    }
  }

  private async findRiskPlanFilesForPatient(
    patientId: string,
    orgId: string,
  ): Promise<PatientRiskPlanFileRow[]> {
    const today = new Date().toISOString().slice(0, 10);
    const riskPlanTypeId = await this.resolveRiskPlanTypeId(orgId);

    const files = await this.dataSource.getRepository(FileRecord).find({
      where: {
        orgId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: patientId,
        isCurrent: true,
        deletedAt: IsNull(),
      },
      order: { updatedAt: 'DESC' },
    });

    return files
      .filter((file) => {
        if (!this.isRiskPlanFile(file, riskPlanTypeId)) return false;
        if (file.expiresAt !== null && file.expiresAt < today) return false;
        return true;
      })
      .map((file) => ({
        id: file.id,
        originalFilename: file.originalFilename,
        byteSize: file.byteSize,
        mimeType: file.mimeType,
        documentType: file.documentType,
        clientFileTypeId: file.clientFileTypeId,
        expiresAt: file.expiresAt,
        versionLabel: file.versionLabel,
        createdAt: file.createdAt,
        updatedAt: file.updatedAt,
      }));
  }

  async listRiskPlans(patientId: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);
    const files = await this.findRiskPlanFilesForPatient(patientId, orgId);
    return successResponse({ files }, 'Risk plans fetched');
  }

  async findRiskPlanFileForDownload(
    patientId: string,
    fileId: string,
    user: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);

    const record = await this.filesService.findOneForOrg(fileId, orgId);
    if (
      record.relatedEntityType !== FileRelatedEntityType.PATIENT ||
      record.relatedEntityId !== patientId
    ) {
      throw new NotFoundException('Risk plan file not found');
    }

    const riskPlanTypeId = await this.resolveRiskPlanTypeId(orgId);
    const carePlanTypeId = await this.resolveCarePlanTypeId(orgId);
    if (
      !this.isRiskPlanDocumentLinkSourceFile(
        record,
        riskPlanTypeId,
        carePlanTypeId,
      )
    ) {
      throw new NotFoundException('Risk plan file not found');
    }

    const today = new Date().toISOString().slice(0, 10);
    if (record.expiresAt !== null && record.expiresAt < today) {
      throw new NotFoundException('Risk plan file not found');
    }

    return record;
  }

  private async findCarePlanDocumentFilesForPatient(
    patientId: string,
    orgId: string,
  ): Promise<PatientCarePlanDocumentFileRow[]> {
    const today = new Date().toISOString().slice(0, 10);
    const carePlanTypeId = await this.resolveCarePlanTypeId(orgId);

    const files = await this.dataSource.getRepository(FileRecord).find({
      where: {
        orgId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: patientId,
        isCurrent: true,
        deletedAt: IsNull(),
      },
      order: { updatedAt: 'DESC' },
    });

    return files
      .filter((file) => {
        if (!this.isCarePlanDocumentFile(file, carePlanTypeId)) return false;
        if (file.expiresAt !== null && file.expiresAt < today) return false;
        return true;
      })
      .map((file) => ({
        id: file.id,
        originalFilename: file.originalFilename,
        byteSize: file.byteSize,
        mimeType: file.mimeType,
        documentType: file.documentType,
        clientFileTypeId: file.clientFileTypeId,
        expiresAt: file.expiresAt,
        versionLabel: file.versionLabel,
        createdAt: file.createdAt,
        updatedAt: file.updatedAt,
      }));
  }

  async listCarePlanDocuments(patientId: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);
    const files = await this.findCarePlanDocumentFilesForPatient(
      patientId,
      orgId,
    );
    return successResponse({ files }, 'Care plan documents fetched');
  }

  async findCarePlanDocumentFileForDownload(
    patientId: string,
    fileId: string,
    user: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);

    const record = await this.filesService.findOneForOrg(fileId, orgId);
    if (
      record.relatedEntityType !== FileRelatedEntityType.PATIENT ||
      record.relatedEntityId !== patientId
    ) {
      throw new NotFoundException('Care plan document not found');
    }

    const carePlanTypeId = await this.resolveCarePlanTypeId(orgId);
    if (!this.isCarePlanDocumentFile(record, carePlanTypeId)) {
      throw new NotFoundException('Care plan document not found');
    }

    const today = new Date().toISOString().slice(0, 10);
    if (record.expiresAt !== null && record.expiresAt < today) {
      throw new NotFoundException('Care plan document not found');
    }

    return record;
  }

  private async buildPatientDeletionWorkflowSnapshot(
    patient: Patient,
  ): Promise<Record<string, unknown>> {
    const [caregiverLinks, careCoordinatorLinks] = await Promise.all([
      this.caregiverPatientRepository.find({
        where: { clientId: patient.id, deletedAt: IsNull() },
      }),
      this.careCoordinatorPatientRepository.find({
        where: { patientId: patient.id, deletedAt: IsNull() },
      }),
    ]);

    return {
      ...patient,
      assignedDspId: caregiverLinks.map((link) => link.userId),
      assignedCareCoordinatorId: careCoordinatorLinks.map(
        (link) => link.careCoordinatorId,
      ),
    };
  }

  private async buildPatientFieldUpdateWorkflowSnapshot(
    patient: Patient,
  ): Promise<Record<string, unknown>> {
    const deletionSnapshot =
      await this.buildPatientDeletionWorkflowSnapshot(patient);
    return {
      ...deletionSnapshot,
      assignedDspId: Array.isArray(deletionSnapshot.assignedDspId)
        ? [...deletionSnapshot.assignedDspId].sort()
        : deletionSnapshot.assignedDspId,
      assignedCareCoordinatorId: Array.isArray(
        deletionSnapshot.assignedCareCoordinatorId,
      )
        ? [...deletionSnapshot.assignedCareCoordinatorId].sort()
        : deletionSnapshot.assignedCareCoordinatorId,
    };
  }

  private async syncCareCoordinatorAssignment(
    patientId: string,
    orgId: string,
    careCoordinatorId?: string | null,
  ): Promise<void> {
    await softRemoveCcpByPatientId(
      this.careCoordinatorPatientRepository,
      patientId,
      null,
    );
    const trimmed = careCoordinatorId?.trim();
    if (!trimmed) return;
    const cc = await this.careCoordinatorRepository.findOne({
      where: { id: trimmed, orgId },
    });
    if (!cc) {
      throw new BadRequestException('Care coordinator not found');
    }
    await this.careCoordinatorPatientRepository.save(
      this.careCoordinatorPatientRepository.create({
        patientId,
        careCoordinatorId: trimmed,
      }),
    );
  }

  private async assertClientPhoneAvailable(
    orgId: string,
    phone: string,
    excludePatientId?: string,
  ): Promise<void> {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return;
    }

    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId })
      .andWhere('patient.deletedAt IS NULL')
      .andWhere(
        "REGEXP_REPLACE(patient.phone, '[^0-9]', '', 'g') = :normalizedPhone",
        { normalizedPhone },
      );

    if (excludePatientId) {
      qb.andWhere('patient.id != :excludePatientId', { excludePatientId });
    }

    const existing = await qb.select(['patient.id']).getOne();
    if (existing) {
      throw new ConflictException(CLIENT_PHONE_DUPLICATE_MESSAGE);
    }
  }

  async checkClientPhoneAvailable(
    phone: string,
    user: AuthTokenPayload,
    excludePatientId?: string,
  ) {
    const { org_id } = user;
    if (!org_id) {
      throw new BadRequestException('Organization not found');
    }

    try {
      await this.assertClientPhoneAvailable(org_id, phone, excludePatientId);
      return successResponse(
        { available: true },
        'Phone number is available for client assignment',
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        return successResponse(
          { available: false },
          CLIENT_PHONE_DUPLICATE_MESSAGE,
        );
      }
      throw error;
    }
  }

  async create(createPatientDto: CreatePatientDto, user: AuthTokenPayload) {
    const {
      dspIds,
      livingWithDspIds,
      careCoordinatorId,
      responsiblePartyIds,
      accessToSensitiveInformation,
      safeZones: rawSafeZones,
      ...rest
    } = createPatientDto;
    const safeZones =
      rawSafeZones !== undefined ? normalizeSafeZones(rawSafeZones) : undefined;
    const { org_id, id: actorUserId } = user;
    if (!org_id) {
      throw new BadRequestException('Organization not found');
    }

    if (rest.phone) {
      await this.assertClientPhoneAvailable(org_id, rest.phone);
    }

    let carePlanLabels =
      rest.carePlanLabels !== undefined
        ? normalizeCarePlanLabels(rest.carePlanLabels)
        : undefined;
    if (carePlanLabels) {
      validateCarePlanLabelFields(carePlanLabels);
      carePlanLabels = await this.sanitizeCarePlanLabelsAgainstHierarchy(
        org_id,
        carePlanLabels,
      );
      if (carePlanLabels.some((item) => item.documentLink)) {
        throw new BadRequestException(
          'Save the client before linking checklist items to documents.',
        );
      }
    }

    const patientPayload = this.patientMilesService.prepareCreatePayload(
      this.patientHoursService.prepareCreatePayload({
        ...rest,
        ...(carePlanLabels !== undefined && { carePlanLabels }),
        ...(safeZones !== undefined && { safeZones }),
        orgId: org_id,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        evvException: rest.evvException ?? false,
        mileageAllowed: rest.mileageAllowed ?? false,
        medicationSupportRequired: rest.medicationSupportRequired ?? false,
      }),
    );
    this.applyCareRatioCoupling(patientPayload);

    const client = await this.patientRepository.save(patientPayload);

    if (rest.profileImageFileId) {
      await this.assertValidPatientProfileImage(
        client.id,
        org_id,
        rest.profileImageFileId,
      );
      await this.patientRepository.update(client.id, {
        profileImageFileId: rest.profileImageFileId,
      });
      client.profileImageFileId = rest.profileImageFileId;
    }

    if (client.availableHours != null) {
      await this.patientHoursService.logManualSetIfChanged(
        client.id,
        null,
        client.availableHours,
        actorUserId,
      );
    }

    if (client.availableMiles != null) {
      await this.patientMilesService.logManualSetIfChanged(
        client.id,
        null,
        client.availableMiles,
        actorUserId,
      );
    }

    if (dspIds && dspIds.length > 0) {
      const dsps = await this.userRepository.findBy({ id: In(dspIds) });
      if (dsps.length !== dspIds.length) {
        throw new BadRequestException('Some DSPs were not found');
      }
      const livingWith = new Set(livingWithDspIds ?? []);
      assertLivingWithDspsAssigned(dspIds, [...livingWith]);
      const caregiverPatientPayloads = dsps.map((dsp) => ({
        clientId: client.id,
        userId: dsp.id,
        livesWithClient: livingWith.has(dsp.id),
      }));
      await this.caregiverPatientRepository.save(caregiverPatientPayloads);
    } else if (livingWithDspIds && livingWithDspIds.length > 0) {
      throw new BadRequestException(
        'DSPs living with the client must be assigned to this client',
      );
    }

    await this.syncCareCoordinatorAssignment(
      client.id,
      org_id,
      careCoordinatorId,
    );

    if (responsiblePartyIds !== undefined) {
      await this.syncResponsiblePartyAssignments(
        client.id,
        org_id,
        responsiblePartyIds,
        accessToSensitiveInformation ?? false,
        actorUserId,
      );
    }

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(org_id, 'PATIENT', TriggerType.CREATION, client),
    );

    return client;
  }

  findAll() {
    return this.patientRepository.find();
  }

  async findByOrgId(
    orgId: string | undefined,
    params: CommonPaginationOptionType,
    columns?: string[],
    user?: AuthTokenPayload,
    all?: boolean,
  ) {
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const { page = 1, limit = 10, search, caregiverId } = params;
    const sortColumn = params.sortColumn
      ? resolveListSortColumn(
          params.sortColumn,
          PATIENT_LIST_SORT_COLUMNS,
          'createdAt',
        )
      : undefined;
    const sortOrder = params.sortOrder;
    const skip = (page - 1) * limit;

    const columnInput = Array.isArray(columns)
      ? columns
      : columns != null
        ? [columns]
        : [];
    const requested = columnInput.flatMap((c) => {
      const n = normalizePatientListSelectField(String(c));
      return n ? [n] : [];
    });
    const columnsToSelect = Array.from(
      new Set([...defaultPatientSelectFields, ...requested]),
    );
    // Primary key required for TypeORM to hydrate entities when using partial select.
    if (!columnsToSelect.includes('id')) {
      columnsToSelect.unshift('id');
    }
    // Keep default sort stable for paginated DISTINCT queries.
    if (!columnsToSelect.includes('createdAt')) {
      columnsToSelect.push('createdAt');
    }

    let matchingPatientIds: string[] | null = null;
    if (search) {
      const searchQueryBuilder = this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.org_id = :orgId', { orgId })
        .leftJoin('patient.caregiverPatients', 'caregiverPatients')
        .leftJoin('caregiverPatients.dsp', 'dspUser')
        .select('DISTINCT patient.id', 'id');

      if (user?.role === UserRoleSlugs[Roles.DSP]) {
        searchQueryBuilder.andWhere('dspUser.id = :userId', {
          userId: user.id,
        });
      }

      searchQueryBuilder.andWhere(
        new Brackets((qb) => {
          qb.where(
            "CONCAT(patient.firstName, ' ', patient.lastName) ILIKE :search",
            { search: `%${search}%` },
          )
            .orWhere('patient.address ILIKE :search', { search: `%${search}%` })
            .orWhere(
              "CONCAT(dspUser.firstName, ' ', dspUser.lastName) ILIKE :search",
              { search: `%${search}%` },
            );
        }),
      );

      const matchingPatients = await searchQueryBuilder.getRawMany();
      matchingPatientIds = matchingPatients.map((p: { id: string }) => p.id);

      if (matchingPatientIds.length === 0) {
        return successResponse({
          rows: [],
          total: 0,
          ...(all ? { page, limit, hasMore: false } : {}),
        });
      }
    }

    const patientQueryBuilder = this.patientRepository
      .createQueryBuilder('patient')
      .where('patient.org_id = :orgId', { orgId })
      .select(columnsToSelect.map((field) => `patient.${field}`))
      .leftJoinAndSelect('patient.caregiverPatients', 'caregiverPatients')
      .leftJoin('caregiverPatients.dsp', 'dspUser')
      .addSelect(['dspUser.id', 'dspUser.firstName', 'dspUser.lastName']);

    if (matchingPatientIds !== null) {
      patientQueryBuilder.andWhere('patient.id IN (:...matchingPatientIds)', {
        matchingPatientIds,
      });
    }

    if (user?.role === UserRoleSlugs[Roles.DSP]) {
      patientQueryBuilder.andWhere('dspUser.id = :userId', {
        userId: user.id,
      });
    }

    const caregiverFilter = caregiverId?.trim();
    if (caregiverFilter) {
      patientQueryBuilder.andWhere('dspUser.id = :caregiverFilterId', {
        caregiverFilterId: caregiverFilter,
      });
    }

    const normalizedSortOrder = resolveListSortOrder(sortOrder, 'DESC');

    if (sortColumn) {
      if (sortColumn === 'dsp' || sortColumn === 'caregiver') {
        patientQueryBuilder
          .orderBy('dspUser.firstName', normalizedSortOrder)
          .addOrderBy('dspUser.lastName', normalizedSortOrder);
      } else if (sortColumn === 'patient' || sortColumn === 'firstName') {
        patientQueryBuilder
          .orderBy('patient.firstName', normalizedSortOrder)
          .addOrderBy('patient.lastName', normalizedSortOrder);
      } else {
        patientQueryBuilder.orderBy(
          `patient.${sortColumn}`,
          normalizedSortOrder,
        );
      }
    } else {
      patientQueryBuilder.orderBy('patient.createdAt', 'DESC');
    }

    if (!all) {
      patientQueryBuilder.skip(skip).take(limit);
    }

    const [rows, total] = await patientQueryBuilder.getManyAndCount();
    const staleClientIds = await this.findClientsWithOutdatedCarePlans(
      orgId,
      rows.map((row) => row.id),
    );
    const staleClientIdSet = new Set(staleClientIds);
    const rowsWithCarePlanFlags = rows.map((row) =>
      Object.assign(row, {
        carePlanNeedsResubmission: staleClientIdSet.has(row.id),
      }),
    );

    return successResponse({
      rows: rowsWithCarePlanFlags,
      total,
      ...(all ? { page, limit, hasMore: skip + rows.length < total } : {}),
    });
  }

  private async findClientsWithOutdatedCarePlans(
    orgId: string,
    candidateClientIds: string[],
  ): Promise<string[]> {
    if (candidateClientIds.length === 0) return [];

    type OutdatedActiveCarePlanRow = { client_id: string | null };
    const rows = await this.dataSource.query<OutdatedActiveCarePlanRow[]>(
      `
        SELECT active.client_id
        FROM (
          SELECT DISTINCT ON (fs.entity_id)
            fs.entity_id AS client_id,
            ftv.version AS submitted_version,
            ft.current_version
          FROM form_submissions fs
          INNER JOIN form_template_versions ftv ON ftv.id = fs.template_version_id
          INNER JOIN form_templates ft
            ON ft.id = fs.template_id
            AND ft.org_id = $1
            AND ft.template_type = 'CARE_PLAN'
            AND ft.deleted_at IS NULL
          WHERE fs.org_id = $1
            AND fs.entity_type = 'CLIENT'
            AND fs.deleted_at IS NULL
            AND fs.entity_id = ANY($2::uuid[])
          ORDER BY fs.entity_id, fs.created_at DESC
        ) active
        WHERE active.submitted_version < active.current_version
      `,
      [orgId, candidateClientIds],
    );

    return rows
      .map((row) => row.client_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  async findAllAsOptions(
    orgId: string | undefined,
    user: AuthTokenPayload,
    removeAssigned?: boolean,
    dspId?: string,
  ) {
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    // Match findByOrgId: filter on patients.org_id directly (avoid organization
    // join + partial select quirks) and join caregiver_patient for DSP scope.
    const queryBuilder = this.patientRepository
      .createQueryBuilder('patients')
      .where('patients.org_id = :orgId', { orgId })
      .select([
        'patients.id',
        'patients.firstName',
        'patients.lastName',
        'patients.address',
        'patients.allowTwoToOneCare',
        'patients.allowThreeToOneCare',
      ]);

    if (user?.role === UserRoleSlugs[Roles.DSP] && !removeAssigned) {
      queryBuilder.innerJoin(
        'patients.caregiverPatients',
        'caregiverPatients',
        'caregiverPatients.userId = :userId',
        { userId: user.id },
      );
    } else {
      queryBuilder.leftJoin('patients.caregiverPatients', 'caregiverPatients');
    }

    if (removeAssigned && dspId) {
      queryBuilder.andWhere(
        new Brackets((qb) => {
          qb.where('caregiverPatients.userId IS NULL').orWhere(
            'caregiverPatients.userId = :dspId',
            { dspId },
          );
        }),
      );
    }

    return queryBuilder.getMany();
  }

  /**
   * Whether the caller may edit a client (drives the View Client "Edit" button).
   * Mirrors the guards on `PUT /patient/:id`: Admin/SuperAdmin role surface plus
   * RBAC `CLIENTS.canEdit` (SuperAdmin bypasses the matrix).
   */
  async resolveCanEditClient(user: AuthTokenPayload): Promise<boolean> {
    if (!user?.id) return false;
    if (user.role === Roles.SUPERADMIN) return true;

    const userInfo = await this.userRepository.findOne({
      where: { id: user.id },
      relations: ['role'],
    });
    const role = userInfo?.role;
    if (!role) return false;

    const slug = role.slug as Roles;
    if (slug === Roles.SUPERADMIN) return true;
    // PUT /patient/:id is not on the DSP / Care Coordinator role surface.
    if (slug === Roles.DSP || slug === Roles.CARE_COORDINATOR) return false;

    const permission = await this.dataSource
      .getRepository(RolePermission)
      .findOne({
        where: { roleId: role.id, module: RbacModule.CLIENTS },
      });
    return Boolean(permission?.canEdit);
  }

  async findOne(id: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    // Patient ids are UUIDs: any other id cannot match a client, so answer
    // 404 instead of letting Postgres reject the cast as a 400 database error
    // (issue #1279).
    if (typeof id !== 'string' || !isUUID(id)) {
      throw new NotFoundException('Patient not found');
    }

    const patient = await this.patientRepository.findOne({
      where: { id, orgId },
      relations: {
        caregiverPatients: { dsp: true },
        careCoordinatorPatients: { careCoordinator: true },
        responsiblePartyPatients: true,
      },
    });

    if (!patient) {
      throw new NotFoundException('Patient not found');
    }

    if (user.role === UserRoleSlugs[Roles.DSP]) {
      const assignment = await this.caregiverPatientRepository.findOne({
        where: {
          clientId: id,
          userId: user.id,
          deletedAt: IsNull(),
        },
      });
      if (!assignment) {
        throw new NotFoundException('Patient not found');
      }
    }

    const {
      caregiverPatients,
      careCoordinatorPatients,
      responsiblePartyPatients,
      ...rest
    } = patient;
    const primaryCc = careCoordinatorPatients?.[0];
    const balanceSummary = await this.patientHoursService.getBalanceSummary(
      patient.id,
      patient.orgId,
    );
    const balanceData = balanceSummary.data as {
      rgAllocatedBalance: number;
      month: string;
      months: string[];
    };
    const milesBalanceSummary =
      await this.patientMilesService.getBalanceSummary(
        patient.id,
        patient.orgId,
      );
    const milesBalanceData = milesBalanceSummary.data as {
      availableMiles: number;
      month: string;
      months: string[];
    };

    const rpLinks = responsiblePartyPatients ?? [];
    const canEdit = await this.resolveCanEditClient(user);

    return {
      ...rest,
      canEdit,
      availableHours: balanceData.rgAllocatedBalance,
      clientHoursMonth: balanceData.month,
      availableHoursMonths: balanceData.months,
      availableMiles: milesBalanceData.availableMiles,
      clientMilesMonth: milesBalanceData.month,
      availableMilesMonths: milesBalanceData.months,
      carePlanLabels: normalizeCarePlanLabels(rest.carePlanLabels),
      caregiverPatients,
      dspIds: caregiverPatients?.map((cp) => cp.userId) || [],
      livingWithDspIds:
        caregiverPatients
          ?.filter((cp) => cp.livesWithClient)
          .map((cp) => cp.userId) || [],
      careCoordinatorId: primaryCc?.careCoordinatorId ?? null,
      responsiblePartyIds: rpLinks.map((link) => link.userId),
      accessToSensitiveInformation: rpLinks.some(
        (link) => link.accessToSensitiveInformation,
      ),
    };
  }

  async getRequiredFileGaps(id: string, orgId: string) {
    const patient = await this.patientRepository.findOne({
      where: { id, orgId },
      select: ['id', 'orgId'],
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }

    const today = new Date().toISOString().slice(0, 10);
    const requiredTypes = await this.clientFileTypeRepository.find({
      where: {
        orgId,
        isRequired: true,
        isActive: true,
        deletedAt: IsNull(),
      },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });

    if (!requiredTypes.length) {
      return successResponse(
        {
          requiredCategories: [],
          missingCategories: [],
          canProceed: true,
        },
        'Required client file gaps fetched',
      );
    }

    const files = await this.dataSource.getRepository(FileRecord).find({
      where: {
        orgId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: id,
        isCurrent: true,
        deletedAt: IsNull(),
      },
      select: ['id', 'documentType', 'clientFileTypeId', 'expiresAt'],
    });

    const requiredCategories = requiredTypes.map((type) => {
      const categoryExpired =
        type.expirationDate !== null && type.expirationDate < today;
      const hasValidFile = files.some((file) => {
        const isMatchingCategory =
          file.clientFileTypeId === type.id ||
          (file.documentType ?? '').trim().toLowerCase() ===
            type.name.trim().toLowerCase();
        if (!isMatchingCategory) return false;
        const isFileExpired = file.expiresAt !== null && file.expiresAt < today;
        return !isFileExpired;
      });

      const isSatisfied = !categoryExpired && hasValidFile;

      return {
        id: type.id,
        name: type.name,
        isSatisfied,
        reason: categoryExpired
          ? 'CATEGORY_EXPIRED'
          : hasValidFile
            ? null
            : 'MISSING_FILE',
      };
    });

    const missingCategories = requiredCategories
      .filter((entry) => !entry.isSatisfied)
      .map((entry) => entry.name);

    return successResponse(
      {
        requiredCategories,
        missingCategories,
        canProceed: missingCategories.length === 0,
      },
      'Required client file gaps fetched',
    );
  }

  /** 3:1 care includes 2:1. Turning 3:1 on forces 2:1 on; turning 2:1 off clears 3:1. */
  private applyCareRatioCoupling(payload: {
    allowTwoToOneCare?: boolean;
    allowThreeToOneCare?: boolean;
  }) {
    if (payload.allowThreeToOneCare === true) {
      payload.allowTwoToOneCare = true;
    } else if (payload.allowTwoToOneCare === false) {
      payload.allowThreeToOneCare = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Checklist tab (Care Supports Checklist) — loads and saves independently of
  // the Information tab's full client update payload.
  // ---------------------------------------------------------------------------

  private async loadChecklistState(
    patientId: string,
    orgId: string,
  ): Promise<{
    carePlanLabels: CarePlanLabelItem[];
    carePlanCustomOptions: string[];
  }> {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
      select: ['id', 'orgId', 'carePlanLabels', 'carePlanCustomOptions'],
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    const carePlanLabels =
      normalizeCarePlanLabels(patient.carePlanLabels) ?? [];
    const raw: unknown[] = Array.isArray(patient.carePlanLabels)
      ? patient.carePlanLabels
      : [];
    const hasLegacyItems = raw.some(
      (item) =>
        !item ||
        typeof item !== 'object' ||
        !(item as Partial<CarePlanLabelItem>).id,
    );
    if (hasLegacyItems) {
      // Legacy rows (plain strings / missing ids) get fresh ids on every read;
      // persist them once so per-item edits and deletes can address them.
      const legacyFix: Partial<Patient> = { carePlanLabels };
      await this.patientRepository.update(patientId, legacyFix);
    }
    return {
      carePlanLabels,
      carePlanCustomOptions: patient.carePlanCustomOptions ?? [],
    };
  }

  /**
   * Org of the caller for a Checklist tab request on `patientId`. Patient ids
   * are UUIDs: any other id (e.g. an unresolved `{patientId}` placeholder)
   * cannot match a client, so it answers 404 "Patient not found" instead of
   * letting Postgres reject the uuid cast as a 400 "Database error"
   * (issue #1292).
   */
  private requireOrgId(user: AuthTokenPayload, patientId?: unknown): string {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    if (
      patientId !== undefined &&
      (typeof patientId !== 'string' || !isUUID(patientId))
    ) {
      throw new NotFoundException('Patient not found');
    }
    return orgId;
  }

  private async saveChecklistLabels(
    patientId: string,
    orgId: string,
    carePlanLabels: unknown[],
    actorUserId: string | undefined,
    carePlanCustomOptions?: string[],
    changeReason?: string,
  ) {
    await this.update(
      patientId,
      {
        carePlanLabels,
        ...(carePlanCustomOptions !== undefined && { carePlanCustomOptions }),
        ...(changeReason !== undefined && { changeReason }),
      } as unknown as UpdatePatientDto,
      actorUserId,
    );
    return this.loadChecklistState(patientId, orgId);
  }

  async getChecklistItems(patientId: string, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user, patientId);
    await this.assertCanAccessClientRiskPlans(patientId, orgId, user);
    const state = await this.loadChecklistState(patientId, orgId);
    return successResponse(state, 'Checklist items fetched');
  }

  async replaceChecklistItems(
    patientId: string,
    dto: ReplacePatientChecklistDto,
    user: AuthTokenPayload,
  ) {
    const orgId = this.requireOrgId(user, patientId);
    await this.loadChecklistState(patientId, orgId);
    const state = await this.saveChecklistLabels(
      patientId,
      orgId,
      dto.carePlanLabels ?? [],
      user.id,
      dto.carePlanCustomOptions,
      dto.changeReason,
    );
    return successResponse(state, 'Checklist items updated');
  }

  async addChecklistItem(
    patientId: string,
    dto: CreatePatientChecklistItemDto,
    user: AuthTokenPayload,
  ) {
    const orgId = this.requireOrgId(user, patientId);
    const current = await this.loadChecklistState(patientId, orgId);
    const { changeReason, ...item } = dto;
    const itemId = item.id ?? randomUUID();
    if (current.carePlanLabels.some((existing) => existing.id === itemId)) {
      throw new ConflictException('Checklist item already exists');
    }
    const state = await this.saveChecklistLabels(
      patientId,
      orgId,
      [...current.carePlanLabels, { ...item, id: itemId }],
      user.id,
      undefined,
      changeReason,
    );
    return successResponse(
      {
        ...state,
        item: state.carePlanLabels.find((item) => item.id === itemId) ?? null,
      },
      'Checklist item added',
    );
  }

  async updateChecklistItem(
    patientId: string,
    itemId: string,
    dto: UpdatePatientChecklistItemDto,
    user: AuthTokenPayload,
  ) {
    const orgId = this.requireOrgId(user, patientId);
    const current = await this.loadChecklistState(patientId, orgId);
    const index = current.carePlanLabels.findIndex(
      (item) => item.id === itemId,
    );
    if (index === -1) {
      throw new NotFoundException('Checklist item not found');
    }

    const { changeReason, ...fields } = dto;
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) patch[key] = value;
    }
    // Keep the note-required alias pair consistent when only one side changes.
    if (
      patch.commentRequired !== undefined &&
      patch.noteRequired === undefined
    ) {
      patch.noteRequired = patch.commentRequired;
    } else if (
      patch.noteRequired !== undefined &&
      patch.commentRequired === undefined
    ) {
      patch.commentRequired = patch.noteRequired;
    }

    const labels: unknown[] = [...current.carePlanLabels];
    labels[index] = { ...current.carePlanLabels[index], ...patch, id: itemId };

    const state = await this.saveChecklistLabels(
      patientId,
      orgId,
      labels,
      user.id,
      undefined,
      changeReason,
    );
    return successResponse(
      {
        ...state,
        item: state.carePlanLabels.find((item) => item.id === itemId) ?? null,
      },
      'Checklist item updated',
    );
  }

  async removeChecklistItem(
    patientId: string,
    itemId: string,
    user: AuthTokenPayload,
    changeReason?: string,
  ) {
    const orgId = this.requireOrgId(user, patientId);
    const current = await this.loadChecklistState(patientId, orgId);
    const remaining = current.carePlanLabels.filter(
      (item) => item.id !== itemId,
    );
    if (remaining.length === current.carePlanLabels.length) {
      throw new NotFoundException('Checklist item not found');
    }
    const state = await this.saveChecklistLabels(
      patientId,
      orgId,
      remaining,
      user.id,
      undefined,
      changeReason,
    );
    return successResponse(state, 'Checklist item removed');
  }

  async update(
    id: string,
    updatePatientDto: UpdatePatientDto,
    actorUserId?: string,
    orgId?: string,
  ) {
    // Scope to the caller's organization so the Edit flow (opened from the
    // org-scoped View Client screen) can never modify another org's client.
    // A non-UUID id cannot match a client: answer "Patient not found" instead
    // of a 400 "Database error" from the uuid cast (issue #1292).
    if (typeof id !== 'string' || !isUUID(id)) {
      throw new BadRequestException('Patient not found');
    }
    const patient = await this.patientRepository.findOne({
      where: orgId ? { id, orgId } : { id },
    });
    if (!patient) {
      throw new BadRequestException('Patient not found');
    }
    const previousRecord =
      await this.buildPatientFieldUpdateWorkflowSnapshot(patient);

    const {
      dspIds,
      livingWithDspIds,
      careCoordinatorId,
      responsiblePartyIds,
      accessToSensitiveInformation,
      carePlanLabels: rawLabels,
      safeZones: rawSafeZones,
      changeReason,
      expectedAvailableHours,
      availableHours: requestedAvailableHours,
      ...rest
    } = updatePatientDto;

    // MED-BUG-10: see resolveProfileHoursChange — a stale form balance is
    // never written back over the monthly bucket.
    const availableHoursChange = await resolveProfileHoursChange(
      requestedAvailableHours,
      expectedAvailableHours,
      () => this.patientHoursService.getBalanceForMonth(id, patient.orgId),
    );

    if (rest.phone !== undefined) {
      await this.assertClientPhoneAvailable(patient.orgId, rest.phone, id);
    }

    if (rest.profileImageFileId !== undefined) {
      await this.assertValidPatientProfileImage(
        id,
        patient.orgId,
        rest.profileImageFileId,
      );
    }

    // Checklist is validated (and the "why" reason enforced) before any write.
    let carePlanLabels =
      rawLabels !== undefined ? normalizeCarePlanLabels(rawLabels) : undefined;
    const checklistHints = buildChecklistHints(rawLabels, carePlanLabels);
    // Diff what the admin sent against what is stored, before the hierarchy
    // clean-up below: dropping legacy header rows is not an admin change.
    const checklistChanges =
      carePlanLabels !== undefined
        ? buildChecklistChanges(
            patient.carePlanLabels,
            carePlanLabels,
            checklistHints,
          )
        : [];
    if (carePlanLabels) {
      validateCarePlanLabelFields(carePlanLabels);
      carePlanLabels = await this.sanitizeCarePlanLabelsAgainstHierarchy(
        patient.orgId,
        carePlanLabels,
      );
      await this.validateCarePlanDocumentLinks(
        id,
        patient.orgId,
        carePlanLabels,
      );
    }
    const checklistReason = assertChecklistChangeReason(
      checklistChanges,
      changeReason,
    );

    const previousMonthlyHoursAllocation = patient.monthlyHoursAllocation;
    const previousAvailableMiles = patient.availableMiles;
    const previousMonthlyMilesAllocation = patient.monthlyMilesAllocation;

    if (dspIds !== undefined) {
      const existingLinks = await this.caregiverPatientRepository.find({
        where: { clientId: id },
      });
      const previouslyLiving = new Set(
        existingLinks
          .filter((link) => link.livesWithClient)
          .map((link) => link.userId),
      );
      const livingIds =
        livingWithDspIds !== undefined
          ? livingWithDspIds
          : dspIds.filter((dspId) => previouslyLiving.has(dspId));
      assertLivingWithDspsAssigned(dspIds, livingIds);

      await softRemoveCaregiverLinksForPatient(
        this.caregiverPatientRepository,
        id,
        actorUserId ?? null,
      );

      if (dspIds.length > 0) {
        const dsps = await this.userRepository.findBy({ id: In(dspIds) });
        if (dsps.length !== dspIds.length) {
          throw new BadRequestException('Some DSPs not found');
        }

        const livingWith = new Set(livingIds);
        const caregiverPatientPayloads = dsps.map((dsp) => ({
          clientId: patient.id,
          userId: dsp.id,
          livesWithClient: livingWith.has(dsp.id),
        }));
        await this.caregiverPatientRepository.save(caregiverPatientPayloads);
      }
    } else if (livingWithDspIds !== undefined) {
      const existingLinks = await this.caregiverPatientRepository.find({
        where: { clientId: id },
      });
      assertLivingWithDspsAssigned(
        existingLinks.map((link) => link.userId),
        livingWithDspIds,
      );
      const livingWith = new Set(livingWithDspIds);
      if (existingLinks.length > 0) {
        await this.caregiverPatientRepository.save(
          existingLinks.map((link) => ({
            ...link,
            livesWithClient: livingWith.has(link.userId),
          })),
        );
      }
    }

    if (careCoordinatorId !== undefined) {
      await this.syncCareCoordinatorAssignment(
        patient.id,
        patient.orgId,
        careCoordinatorId,
      );
    }

    if (responsiblePartyIds !== undefined) {
      await this.syncResponsiblePartyAssignments(
        patient.id,
        patient.orgId,
        responsiblePartyIds,
        accessToSensitiveInformation ?? false,
        actorUserId,
      );
    } else if (accessToSensitiveInformation !== undefined) {
      const existingLinks = await this.responsiblePartyPatientRepository.find({
        where: { clientId: id },
      });
      if (existingLinks.length > 0) {
        await this.responsiblePartyPatientRepository.save(
          existingLinks.map((link) => ({
            ...link,
            accessToSensitiveInformation,
          })),
        );
      }
    }

    const safeZones =
      rawSafeZones !== undefined ? normalizeSafeZones(rawSafeZones) : undefined;

    const updatePayload: Partial<Patient> = {
      ...rest,
      updatedBy: actorUserId,
      ...(carePlanLabels !== undefined && { carePlanLabels }),
      ...(safeZones !== undefined && { safeZones }),
      // Turning the flag off must also destroy the shared link and password.
      ...(rest.medicationSupportRequired === false && {
        medicationSupportAccessToken: null,
        medicationSupportPasswordHash: null,
        medicationSupportPasswordUpdatedAt: null,
      }),
    };
    const previousAllowTwoToOne = patient.allowTwoToOneCare;
    this.applyCareRatioCoupling(updatePayload);
    const updateResult = await this.savePatientUpdate(
      patient,
      updatePayload,
      checklistReason
        ? { reason: checklistReason, changes: checklistChanges }
        : null,
      actorUserId,
    );

    if (
      previousAllowTwoToOne === true &&
      updatePayload.allowTwoToOneCare === false
    ) {
      await this.shiftScheduleService.endSchedulesWithTwoSlotsForClient(id);
    }

    if (availableHoursChange) {
      await this.patientHoursService.logManualSetIfChanged(
        id,
        availableHoursChange.before,
        availableHoursChange.after,
        actorUserId,
      );
    }
    if (rest.monthlyHoursAllocation !== undefined) {
      await this.patientHoursService.logAllocatedTotalChangeIfChanged(
        id,
        previousMonthlyHoursAllocation,
        rest.monthlyHoursAllocation,
        actorUserId,
      );
    }

    if (rest.availableMiles !== undefined) {
      await this.patientMilesService.logManualSetIfChanged(
        id,
        previousAvailableMiles,
        rest.availableMiles,
        actorUserId,
      );
    }
    if (rest.monthlyMilesAllocation !== undefined) {
      await this.patientMilesService.logAllocatedTotalChangeIfChanged(
        id,
        previousMonthlyMilesAllocation,
        rest.monthlyMilesAllocation,
        actorUserId,
      );
    }

    const updatedPatient = await this.patientRepository.findOne({
      where: { id },
    });
    const currentRecord = updatedPatient
      ? await this.buildPatientFieldUpdateWorkflowSnapshot(updatedPatient)
      : {
          ...previousRecord,
          ...rest,
        };
    const changedFields = buildChangedFields(
      previousRecord,
      currentRecord,
      PATIENT_FIELD_UPDATE_FIELDS,
    );
    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(patient.orgId, 'PATIENT', TriggerType.UPDATE, {
        ...patient,
        ...rest,
      }),
    );
    if (Object.keys(changedFields).length > 0) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          patient.orgId,
          'PATIENT',
          TriggerType.FIELD_UPDATE,
          currentRecord,
          {
            previousRecord,
            changedFields,
          },
        ),
      );

      if (
        this.clientCareChangeService.hasImportantClientChanges(changedFields)
      ) {
        void this.clientCareChangeService
          .processPatientFieldUpdate({
            orgId: patient.orgId,
            clientId: id,
            actorUserId,
            changedFields,
          })
          .catch((error: unknown) => {
            this.logger.error(
              `Client care change processing failed for patient ${id}: ${
                error instanceof Error ? error.message : 'unknown'
              }`,
              error instanceof Error ? error.stack : undefined,
            );
          });
      } else {
        void this.clientCareChangeService
          .cancelPendingForUnassignedDsps(patient.orgId, id)
          .catch((error: unknown) => {
            this.logger.warn(
              `Cancel unassigned care-change acks failed for patient ${id}: ${
                error instanceof Error ? error.message : 'unknown'
              }`,
            );
          });
      }
    } else if (dspIds !== undefined) {
      void this.clientCareChangeService
        .cancelPendingForUnassignedDsps(patient.orgId, id)
        .catch((error: unknown) => {
          this.logger.warn(
            `Cancel unassigned care-change acks failed for patient ${id}: ${
              error instanceof Error ? error.message : 'unknown'
            }`,
          );
        });
    }

    return updateResult;
  }

  /**
   * Writes the patient update. When the checklist changed, the change log row
   * (reason + change list) and the audit log entry are written in the same
   * transaction, so a saved checklist change always has its "why".
   */
  private async savePatientUpdate(
    patient: Pick<Patient, 'id' | 'orgId'>,
    updatePayload: Partial<Patient>,
    checklistChange: { reason: string; changes: ChecklistItemChange[] } | null,
    actorUserId?: string,
  ): Promise<UpdateResult> {
    if (!checklistChange) {
      return this.patientRepository.update(patient.id, updatePayload);
    }
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .getRepository(Patient)
        .update(patient.id, updatePayload);
      const logRepo = manager.getRepository(ClientChecklistChangeLog);
      const log = await logRepo.save(
        logRepo.create({
          orgId: patient.orgId,
          patientId: patient.id,
          userId: actorUserId ?? null,
          reason: checklistChange.reason,
          changes: checklistChange.changes,
        }),
      );
      const auditRepo = manager.getRepository(AuditLog);
      await auditRepo.save(
        auditRepo.create({
          serviceName: 'client_checklist',
          operationType: 'CLIENT_CHECKLIST_CHANGED',
          requestUrl: `/patient/${patient.id}`,
          requestMethod: 'PUT',
          requestBody: JSON.stringify({
            changeLogId: log.id,
            patientId: patient.id,
            reason: checklistChange.reason,
            changesMade: checklistChange.changes.map(
              (change) => change.summary,
            ),
            changes: checklistChange.changes,
          }),
          responseStatusCode: 200,
          success: true,
          ...(actorUserId ? { actorUserId } : {}),
          orgId: patient.orgId,
        }),
      );
      return result;
    });
  }

  /** Checklist change history for a client, newest first. */
  async getChecklistChangeHistory(
    patientId: string,
    orgId: string,
    page = 1,
    limit = 20,
  ) {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
      select: ['id'],
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(Math.max(1, limit), 100);
    const skip = (safePage - 1) * safeLimit;

    const [logs, total] = await this.dataSource
      .getRepository(ClientChecklistChangeLog)
      .findAndCount({
        where: { patientId, orgId },
        relations: { user: true },
        order: { createdAt: 'DESC' },
        skip,
        take: safeLimit,
      });

    const rows = logs.map((log) => ({
      id: log.id,
      reason: log.reason,
      changes: log.changes,
      changesMade: (log.changes ?? []).map((change) => change.summary),
      userId: log.userId,
      changedByName: log.user
        ? `${log.user.firstName ?? ''} ${log.user.lastName ?? ''}`.trim() ||
          null
        : null,
      createdAt: log.createdAt,
    }));

    return successResponse(
      {
        rows,
        total,
        page: safePage,
        limit: safeLimit,
        hasMore: skip + rows.length < total,
      },
      'Checklist change history fetched successfully',
    );
  }

  /**
   * Soft-delete patient and related records: PATIENT files (all versions),
   * visits, DSP / care-coordinator junction rows, then the patient.
   * Runs in one transaction.
   */
  async remove(id: string, actorUserId?: string) {
    const patient = await this.patientRepository.findOne({
      where: { id },
    });
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    const workflowSnapshot =
      await this.buildPatientDeletionWorkflowSnapshot(patient);

    const deletedBy = actorUserId ?? null;
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update(FileRecord)
        .set({ deletedBy, deletedAt: now })
        .where('related_entity_type = :type', {
          type: FileRelatedEntityType.PATIENT,
        })
        .andWhere('related_entity_id = :pid', { pid: id })
        .andWhere('org_id = :orgId', { orgId: patient.orgId })
        .andWhere('deleted_at IS NULL')
        .execute();

      await manager
        .createQueryBuilder()
        .update(Visit)
        .set({ deletedBy, deletedAt: now })
        .where('patient_id = :pid', { pid: id })
        .andWhere('deleted_at IS NULL')
        .execute();

      await softRemoveCaregiverLinksForPatient(
        manager.getRepository(CaregiverPatient),
        id,
        deletedBy,
      );
      await softRemoveResponsiblePartyLinksForPatient(
        manager.getRepository(ResponsiblePartyPatient),
        id,
        deletedBy,
      );
      await softRemoveCcpByPatientId(
        manager.getRepository(CareCoordinatorPatient),
        id,
        deletedBy,
      );

      await manager.update(Patient, id, { deletedBy });
      await manager.getRepository(Patient).softDelete(id);
    });

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        patient.orgId,
        'PATIENT',
        TriggerType.DELETION,
        workflowSnapshot,
      ),
    );
  }
}
