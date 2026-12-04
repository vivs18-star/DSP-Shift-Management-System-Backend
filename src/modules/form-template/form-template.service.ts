import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  EntityManager,
  In,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import { successResponse } from '@common/utils';
import {
  FormSubmission,
  FormSubmissionStatus,
} from '@modules/form-submission/entities/form-submission.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import { FormFolder } from '@modules/form-folder/entities/form-folder.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import {
  FormEntityScope,
  FormTemplate,
  FormTemplateStatus,
  FormTemplateTargetAudience,
  FormTemplateType,
  isClientAudienceTemplateType,
  isEmergencyPlanTemplateType,
  supportsSelectableClientAudience,
} from './entities/form-template.entity';
import {
  FormTemplateVersion,
  FormTemplateVersionStatus,
} from './entities/form-template-version.entity';
import { CreateFormTemplateDto } from './dto/create-form-template.dto';
import { UpdateFormTemplateDto } from './dto/update-form-template.dto';
import { UpdateVersionDto } from './dto/update-version.dto';
import { ListFormTemplatesDto } from './dto/list-form-templates.dto';
import type { FormField, FormTemplateSchema } from './form-template.types';
import {
  buildFormAssignedNotificationMessage,
  formNotificationChannel,
  withFormDeepLink,
} from './utils/form-notification-deep-link.util';
import {
  annotateSchemaFieldSupport,
  canDiscardVersion,
  findUnsupportedFields,
  getUnsupportedFieldsPublishError,
  normalizeVersionNotes,
} from './utils/form-template-version.util';

const DUPLICATE_TEMPLATE_NAME_MESSAGE =
  'A form template with this name already exists';
const FORM_TEMPLATE_NAME_UNIQUE_INDEX = 'UQ_form_templates_org_name_active';
const ADMIN_FORM_ROLES = new Set<string>([Roles.ADMIN, Roles.SUPERADMIN]);

type AudienceTarget = Pick<
  FormTemplate | FormTemplateVersion,
  'targetAudience' | 'targetAllEntities' | 'targetEntityIds' | 'userRoles'
>;

type AudienceTargetDto = Pick<
  CreateFormTemplateDto | UpdateFormTemplateDto | UpdateVersionDto,
  'targetAudience' | 'targetAllEntities' | 'targetEntityIds' | 'userRoles'
>;
function canManageAllFormFolders(role?: string | null) {
  return !!role && ADMIN_FORM_ROLES.has(role.toUpperCase());
}

function isDraftSchemaValid(s: unknown): s is FormTemplateSchema {
  if (s === null || s === undefined || typeof s !== 'object') {
    return false;
  }
  const o = s as Record<string, unknown>;
  if (!Array.isArray(o.fields)) return false;
  for (const f of o.fields) {
    if (typeof f !== 'object' || f === null) return false;
    const field = f as Record<string, unknown>;
    if (typeof field.id !== 'string' || typeof field.type !== 'string') {
      return false;
    }
  }
  return true;
}

function getChoiceOptionMin(field: FormField) {
  switch (field.type) {
    case 'checkbox':
    case 'select':
      return 1;
    case 'radio':
      return 2;
    default:
      return 0;
  }
}

function getOptionCount(field: FormField) {
  return (field.options ?? []).filter((option) => {
    const label = typeof option === 'string' ? option : option.label;
    return label.trim() !== '';
  }).length;
}

function hasDuplicateChoiceOptions(field: FormField) {
  if (
    field.type !== 'radio' &&
    field.type !== 'checkbox' &&
    field.type !== 'select'
  ) {
    return false;
  }

  const normalizedOptions = (field.options ?? [])
    .map((option) => (typeof option === 'string' ? option : option.label))
    .map((label) => label.trim().toLowerCase())
    .filter(Boolean);

  return new Set(normalizedOptions).size !== normalizedOptions.length;
}

function validatePublishableSchema(schema: FormTemplateSchema) {
  const unsupportedError = getUnsupportedFieldsPublishError(schema);
  if (unsupportedError) {
    throw new BadRequestException(unsupportedError);
  }
  for (const field of schema.fields) {
    if (!field.label || !field.label.trim()) {
      throw new BadRequestException(
        'All fields must have a label before publishing',
      );
    }

    const min = getChoiceOptionMin(field);
    if (min > 0 && getOptionCount(field) < min) {
      throw new BadRequestException(
        `${field.label} must have at least ${min} option${
          min === 1 ? '' : 's'
        } before publishing`,
      );
    }

    if (hasDuplicateChoiceOptions(field)) {
      throw new BadRequestException(
        `${field.label} options must be unique before publishing`,
      );
    }

    if (
      (field.type === 'text' || field.type === 'textarea') &&
      field.validations?.minLength !== undefined &&
      field.validations?.maxLength !== undefined &&
      field.validations.minLength > field.validations.maxLength
    ) {
      throw new BadRequestException(
        `${field.label}: Min Length cannot be greater than Max Length`,
      );
    }

    if (
      field.type === 'number' &&
      field.validations?.min !== undefined &&
      field.validations?.max !== undefined &&
      field.validations.min > field.validations.max
    ) {
      throw new BadRequestException(
        `${field.label}: Min Value cannot be greater than Max Value`,
      );
    }

    if (
      field.type === 'date' &&
      field.validations?.minDate &&
      field.validations?.maxDate &&
      field.validations.minDate > field.validations.maxDate
    ) {
      throw new BadRequestException(
        `${field.label}: Min Date cannot be after Max Date`,
      );
    }

    if (
      field.type === 'time' &&
      field.validations?.minTime &&
      field.validations?.maxTime &&
      field.validations.minTime > field.validations.maxTime
    ) {
      throw new BadRequestException(
        `${field.label}: Min Time cannot be after Max Time`,
      );
    }

    if (
      field.type === 'time' &&
      field.validations?.timeStep !== undefined &&
      field.validations.timeStep <= 0
    ) {
      throw new BadRequestException(
        `${field.label}: Time Step must be greater than 0`,
      );
    }

    if (field.type === 'file_upload') {
      if (!field.validations?.accept) {
        throw new BadRequestException(
          `${field.label}: At least one accepted file type is required`,
        );
      }
      if (
        field.validations?.maxFileSizeMb !== undefined &&
        field.validations.maxFileSizeMb <= 0
      ) {
        throw new BadRequestException(
          `${field.label}: Max Size must be greater than 0`,
        );
      }
      if (
        field.validations?.maxFiles !== undefined &&
        field.validations.maxFiles <= 0
      ) {
        throw new BadRequestException(
          `${field.label}: Max Files must be greater than 0`,
        );
      }
    }
  }
}

function requireOrgId(orgId: string | undefined): string {
  if (!orgId) {
    throw new BadRequestException('Organization context is required');
  }
  return orgId;
}

function normalizeTemplateName(name: string): string {
  return name.trim().toLowerCase();
}

@Injectable()
export class FormTemplateService {
  constructor(
    @InjectRepository(FormTemplate)
    private readonly templateRepo: Repository<FormTemplate>,
    @InjectRepository(FormTemplateVersion)
    private readonly versionRepo: Repository<FormTemplateVersion>,
    @InjectRepository(FormSubmission)
    private readonly submissionRepo: Repository<FormSubmission>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(FormFolder)
    private readonly formFolderRepo: Repository<FormFolder>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    private readonly actionItemService: ActionItemService,
    private readonly notificationService: NotificationService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async findAll(
    orgId: string,
    filters: ListFormTemplatesDto,
    user: { id: string; role?: string; roleId?: string | null },
  ) {
    const org = requireOrgId(orgId);
    const shouldPaginate =
      filters.page !== undefined || filters.limit !== undefined;
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 10));
    const skip = (page - 1) * limit;
    const search = filters.search?.trim();
    const emptyResponse = shouldPaginate
      ? { data: [], total: 0, page, limit, hasMore: false }
      : [];
    const accessibleFolderIds = await this.getAccessibleFolderIds(
      org,
      user.roleId,
      user.role,
    );
    const role = user.role?.toUpperCase();
    if (role && !ADMIN_FORM_ROLES.has(role)) {
      if (!user.roleId) {
        return successResponse(emptyResponse, 'Form templates');
      }
      return this.findPublishedForUser(org, user.id, user.roleId);
    }

    const query = this.templateRepo
      .createQueryBuilder('template')
      .leftJoinAndSelect('template.createdBy', 'createdBy')
      .where('template.org_id = :orgId', { orgId: org });

    if (accessibleFolderIds.length === 0) {
      return successResponse(emptyResponse, 'Form templates');
    }

    if (filters.folderId) {
      if (!accessibleFolderIds.includes(filters.folderId)) {
        return successResponse(emptyResponse, 'Form templates');
      }
      query.andWhere('template.folder_id = :folderId', {
        folderId: filters.folderId,
      });
    } else {
      query.andWhere('template.folder_id IN (:...folderIds)', {
        folderIds: accessibleFolderIds,
      });
    }

    if (filters.status !== undefined) {
      query.andWhere('template.status = :status', { status: filters.status });
    }
    if (filters.templateType !== undefined) {
      query.andWhere('template.template_type = :templateType', {
        templateType: filters.templateType,
      });
    }
    if (filters.userRole === 'ADMIN_ONLY') {
      query
        .andWhere('template.target_audience = :roleAudience', {
          roleAudience: FormTemplateTargetAudience.USER_ROLES,
        })
        .andWhere('cardinality(template.user_roles) = 0');
    } else if (filters.userRole) {
      query
        .andWhere('template.target_audience = :roleAudience', {
          roleAudience: FormTemplateTargetAudience.USER_ROLES,
        })
        .andWhere('CAST(:roleId AS uuid) = ANY(template.user_roles)', {
          roleId: filters.userRole,
        });
    }

    if (search) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('template.name ILIKE :search', {
            search: `%${search}%`,
          }).orWhere('template.description ILIKE :search', {
            search: `%${search}%`,
          });
        }),
      );
    }

    query
      .orderBy('template.updatedAt', 'DESC')
      .addOrderBy('template.id', 'DESC');

    if (shouldPaginate) {
      const [rows, total] = await query
        .skip(skip)
        .take(limit)
        .getManyAndCount();
      return successResponse(
        {
          data: rows,
          total,
          page,
          limit,
          hasMore: skip + rows.length < total,
        },
        'Form templates',
      );
    }

    const rows = await query.getMany();
    return successResponse(rows, 'Form templates');
  }

  async findOne(orgId: string, id: string) {
    const org = requireOrgId(orgId);
    const template = await this.templateRepo.findOne({
      where: { id, orgId: org },
      relations: ['createdBy'],
    });
    if (!template) {
      throw new NotFoundException('Form template not found');
    }

    let latestPublishedVersion: FormTemplateVersion | null = null;
    if (template.currentVersion > 0) {
      latestPublishedVersion = await this.versionRepo.findOne({
        where: {
          templateId: template.id,
          version: template.currentVersion,
        },
        relations: ['publishedBy', 'createdBy'],
      });
    }

    const draftVersion = await this.versionRepo.findOne({
      where: {
        templateId: template.id,
        status: FormTemplateVersionStatus.DRAFT,
      },
      relations: ['createdBy'],
    });

    return successResponse(
      { template, latestPublishedVersion, draftVersion },
      'Form template',
    );
  }

  async findPublishedForUser(
    orgId: string,
    userId: string,
    roleId: string,
    role?: string | null,
  ) {
    const org = requireOrgId(orgId);
    const accessibleFolderIds = await this.getAccessibleFolderIds(org, roleId);
    const templates = await this.templateRepo
      .createQueryBuilder('template')
      .where('template.org_id = :orgId', { orgId: org })
      .andWhere('template.status = :status', {
        status: FormTemplateStatus.PUBLISHED,
      })
      .andWhere('template.template_type = :templateType', {
        templateType: FormTemplateType.GENERIC_FORM,
      })
      .andWhere('template.current_version > 0')
      .andWhere(
        accessibleFolderIds.length > 0
          ? 'template.folder_id IN (:...folderIds)'
          : '1 = 0',
        accessibleFolderIds.length > 0
          ? { folderIds: accessibleFolderIds }
          : {},
      )
      .andWhere(
        `(
          (template.target_audience = :roleAudience AND CAST(:roleId AS uuid) = ANY(template.user_roles))
          OR (
            template.target_audience = :userAudience
            AND CAST(:roleId AS uuid) = ANY(template.user_roles)
            AND CAST(:userId AS uuid) = ANY(template.target_entity_ids)
          )
          OR (
            CAST(:userId AS uuid) = ANY(template.target_entity_ids)
          )
        )`,
        {
          roleAudience: FormTemplateTargetAudience.USER_ROLES,
          userAudience: FormTemplateTargetAudience.INDIVIDUAL_USER,
          roleId,
          userId,
        },
      )
      .orderBy('template.updated_at', 'DESC')
      .getMany();

    const templateIds = templates.map((template) => template.id);
    let rows: Array<{
      template: FormTemplate;
      publishedVersion: FormTemplateVersion;
      hasSubmitted: boolean;
      submissionStatus: 'PENDING' | 'DRAFT' | 'SUBMITTED';
      submissionId: string | null;
      submittedAt: Date | string | null;
      client?: {
        id: string;
        firstName: string | null;
        lastName: string | null;
      };
      entityType?: string | null;
      entityId?: string | null;
    }> = [];

    if (templateIds.length > 0) {
      const submissions = await this.submissionRepo.find({
        where: {
          orgId: org,
          templateId: In(templateIds),
          submittedById: userId,
        },
        relations: ['templateVersion'],
        order: { createdAt: 'DESC' },
      });
      const submissionByVersion = new Map<string, FormSubmission>();
      submissions.forEach((submission) => {
        if (!submissionByVersion.has(submission.templateVersionId)) {
          submissionByVersion.set(submission.templateVersionId, submission);
        }
      });
      const submittedVersionIds = Array.from(submissionByVersion.keys());

      const publishedVersions = await this.versionRepo.find({
        where: {
          templateId: In(templateIds),
          status: FormTemplateVersionStatus.PUBLISHED,
        },
        order: { createdAt: 'DESC' },
      });
      const submittedVersions =
        submittedVersionIds.length > 0
          ? await this.versionRepo.find({
              where: {
                id: In(submittedVersionIds),
                templateId: In(templateIds),
              },
            })
          : [];

      const uniqueVersions = new Map<string, FormTemplateVersion>();
      [...publishedVersions, ...submittedVersions].forEach((version) => {
        uniqueVersions.set(version.id, version);
      });

      const versionsByTemplate = new Map<string, FormTemplateVersion[]>();
      Array.from(uniqueVersions.values())
        .sort((a, b) => b.version - a.version)
        .forEach((version) => {
          const templateVersions =
            versionsByTemplate.get(version.templateId) ?? [];
          templateVersions.push(version);
          versionsByTemplate.set(version.templateId, templateVersions);
        });

      rows = templates.flatMap((template) =>
        (versionsByTemplate.get(template.id) ?? []).map((version) => {
          const submission = submissionByVersion.get(version.id) ?? null;

          const submissionStatus = submission
            ? submission.status === FormSubmissionStatus.SUBMITTED
              ? 'SUBMITTED'
              : 'DRAFT'
            : 'PENDING';

          return {
            template,
            publishedVersion: version,
            hasSubmitted: submissionStatus === 'SUBMITTED',
            submissionStatus,
            submissionId: submission?.id ?? null,
            submittedAt: submission?.submittedAt ?? null,
          };
        }),
      );
    }

    if (canManageAllFormFolders(role)) {
      const carePlanRows = await this.findSubmittedCarePlanRowsForAdmin(org);
      rows = [...rows, ...carePlanRows];
    }

    return successResponse(rows, 'Form templates');
  }

  private async findSubmittedCarePlanRowsForAdmin(orgId: string) {
    const carePlanSubmissions = await this.submissionRepo
      .createQueryBuilder('submission')
      .innerJoinAndSelect('submission.template', 'template')
      .innerJoinAndSelect('submission.templateVersion', 'templateVersion')
      .where('submission.org_id = :orgId', { orgId })
      .andWhere('submission.status = :status', {
        status: FormSubmissionStatus.SUBMITTED,
      })
      .andWhere('submission.entity_type = :entityType', {
        entityType: FormEntityScope.CLIENT,
      })
      .andWhere('submission.entity_id IS NOT NULL')
      .andWhere('template.template_type = :templateType', {
        templateType: FormTemplateType.CARE_PLAN,
      })
      .orderBy('submission.submitted_at', 'DESC')
      .addOrderBy('submission.created_at', 'DESC')
      .getMany();

    if (carePlanSubmissions.length === 0) {
      return [];
    }

    const clientIds = Array.from(
      new Set(
        carePlanSubmissions
          .map((row) => row.entityId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const clients =
      clientIds.length > 0
        ? await this.patientRepo.find({
            where: { id: In(clientIds), orgId },
            select: ['id', 'firstName', 'lastName'],
          })
        : [];
    const clientById = new Map(clients.map((client) => [client.id, client]));

    return carePlanSubmissions.map((submission) => {
      const client = submission.entityId
        ? clientById.get(submission.entityId)
        : undefined;

      return {
        template: submission.template,
        publishedVersion: submission.templateVersion,
        hasSubmitted: true,
        submissionStatus: 'SUBMITTED' as const,
        submissionId: submission.id,
        submittedAt: submission.submittedAt,
        entityType: submission.entityType,
        entityId: submission.entityId,
        client: client
          ? {
              id: client.id,
              firstName: client.firstName,
              lastName: client.lastName,
            }
          : undefined,
      };
    });
  }

  async findPublishedCarePlansForClient(orgId: string, clientId: string) {
    const org = requireOrgId(orgId);
    const client = await this.patientRepo.findOne({
      where: { id: clientId, orgId: org },
      select: ['id'],
    });
    if (!client) {
      throw new NotFoundException('Client not found');
    }

    const templates = await this.templateRepo
      .createQueryBuilder('template')
      .where('template.org_id = :orgId', { orgId: org })
      .andWhere('template.status = :status', {
        status: FormTemplateStatus.PUBLISHED,
      })
      .andWhere('template.current_version > 0')
      .andWhere('template.template_type = :templateType', {
        templateType: FormTemplateType.CARE_PLAN,
      })
      .andWhere(
        '(template.target_all_entities = true OR CAST(:clientId AS uuid) = ANY(template.target_entity_ids))',
        { clientId },
      )
      .orderBy('template.updated_at', 'DESC')
      .getMany();

    return successResponse(templates, 'Care plan templates');
  }

  /** Published emergency-plan form templates for the org (catalog for add-plan UI). */
  async findPublishedEmergencyPlanTemplates(orgId: string) {
    const org = requireOrgId(orgId);
    const templates = await this.templateRepo
      .createQueryBuilder('template')
      .where('template.org_id = :orgId', { orgId: org })
      .andWhere('template.status = :status', {
        status: FormTemplateStatus.PUBLISHED,
      })
      .andWhere('template.current_version > 0')
      .andWhere('template.template_type = :templateType', {
        templateType: FormTemplateType.EMERGENCY_PLAN,
      })
      .orderBy('template.name', 'ASC')
      .addOrderBy('template.updated_at', 'DESC')
      .getMany();

    return successResponse(templates, 'Emergency plan templates');
  }

  private async normalizeUserRoles(userRoles: string[] = []) {
    const uniqueRoleIds = Array.from(new Set(userRoles));
    if (uniqueRoleIds.length === 0) {
      throw new BadRequestException('Please select a role');
    }
    if (uniqueRoleIds.length > 1) {
      throw new BadRequestException('Select only one role for this template');
    }

    const roles = await this.roleRepo.find({
      where: { id: In(uniqueRoleIds) },
    });
    if (roles.length !== uniqueRoleIds.length) {
      throw new BadRequestException(
        'One or more selected user roles are invalid',
      );
    }

    const superAdminRole = roles.find(
      (role) => role.slug === String(Roles.SUPERADMIN),
    );
    if (superAdminRole) {
      throw new BadRequestException(
        'SuperAdmin does not need to be selected for form visibility',
      );
    }

    return uniqueRoleIds;
  }

  private normalizeTargetAudience(
    targetAudience?: FormTemplateTargetAudience,
  ): FormTemplateTargetAudience {
    return targetAudience ?? FormTemplateTargetAudience.USER_ROLES;
  }

  private async normalizeTargetUsers(
    orgId: string,
    roleIds: string[],
    targetEntityIds: string[] = [],
  ) {
    const uniqueUserIds = Array.from(new Set(targetEntityIds));
    if (uniqueUserIds.length === 0) {
      throw new BadRequestException(
        'Select at least one user from the selected role',
      );
    }

    const users = await this.userRepo
      .createQueryBuilder('user')
      .innerJoin('user.userOrgs', 'userOrg', 'userOrg.orgId = :orgId', {
        orgId,
      })
      .where('user.id IN (:...userIds)', { userIds: uniqueUserIds })
      .andWhere('user.role_id IN (:...roleIds)', { roleIds })
      .getMany();

    if (users.length !== uniqueUserIds.length) {
      throw new BadRequestException(
        'One or more selected users are invalid for the selected role',
      );
    }

    return uniqueUserIds;
  }

  private normalizeTemplateType(templateType?: FormTemplateType) {
    return templateType ?? FormTemplateType.GENERIC_FORM;
  }

  private async normalizeTargetClients(
    orgId: string,
    targetEntityIds: string[] = [],
  ) {
    const uniqueClientIds = Array.from(new Set(targetEntityIds));
    if (uniqueClientIds.length === 0) {
      throw new BadRequestException('Select at least one client');
    }

    const clients = await this.patientRepo.find({
      where: { id: In(uniqueClientIds), orgId },
      select: ['id'],
    });
    if (clients.length !== uniqueClientIds.length) {
      throw new BadRequestException('One or more selected clients are invalid');
    }

    return uniqueClientIds;
  }

  private getTemplateType(target: AudienceTarget): FormTemplateType {
    return (
      (target as { templateType?: FormTemplateType }).templateType ??
      FormTemplateType.GENERIC_FORM
    );
  }

  private async getAccessibleFolders(
    orgId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const query = this.formFolderRepo
      .createQueryBuilder('folder')
      .where('folder.org_id = :orgId', { orgId })
      .andWhere('folder.is_active = true')
      .orderBy('folder.sort_order', 'ASC')
      .addOrderBy('folder.created_at', 'ASC');

    if (!canManageAllFormFolders(role)) {
      if (!roleId) return [];
      query.andWhere('CAST(:roleId AS uuid) = ANY(folder.role_ids)', {
        roleId,
      });
    }

    return query.getMany();
  }

  private async getAccessibleFolderIds(
    orgId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const folders = await this.getAccessibleFolders(orgId, roleId, role);
    return folders.map((folder) => folder.id);
  }

  private async requireAccessibleFolder(
    orgId: string,
    folderId: string | undefined,
    roleId?: string | null,
    role?: string | null,
  ) {
    if (!folderId) {
      throw new BadRequestException('Please select a folder');
    }
    const folder = await this.formFolderRepo.findOne({
      where: { id: folderId, orgId, isActive: true },
    });
    if (!folder) {
      throw new BadRequestException('Selected folder is not available');
    }
    if (!canManageAllFormFolders(role)) {
      if (!roleId || !folder.roleIds.includes(roleId)) {
        throw new BadRequestException('Selected folder is not available');
      }
    }
    return folder;
  }

  private async countUsersForRole(
    orgId: string,
    roleId: string,
    em?: EntityManager,
  ) {
    const repo = em ? em.getRepository(User) : this.userRepo;
    return repo
      .createQueryBuilder('user')
      .innerJoin('user.userOrgs', 'userOrg', 'userOrg.orgId = :orgId', {
        orgId,
      })
      .where('user.role_id = :roleId', { roleId })
      .getCount();
  }

  private async assertPublishAudience(
    orgId: string,
    target: AudienceTarget,
    em: EntityManager,
    templateType?: FormTemplateType,
  ) {
    const effectiveTemplateType = templateType ?? this.getTemplateType(target);
    if (isEmergencyPlanTemplateType(effectiveTemplateType)) {
      // Audience is org-wide; assignment happens on emergency plans, not templates.
      return;
    }
    if (isClientAudienceTemplateType(effectiveTemplateType)) {
      if (
        target.targetAudience === FormTemplateTargetAudience.INDIVIDUAL_USER &&
        target.targetEntityIds.length === 0
      ) {
        throw new BadRequestException('Select at least one client');
      }
      return;
    }

    const roleId = target.userRoles[0];
    if (!roleId) {
      throw new BadRequestException('Please select a role');
    }

    const roleUserCount = await this.countUsersForRole(orgId, roleId, em);
    if (roleUserCount === 0) {
      throw new BadRequestException("Selected role doesn't have any user");
    }

    if (
      target.targetAudience === FormTemplateTargetAudience.INDIVIDUAL_USER &&
      target.targetEntityIds.length === 0
    ) {
      throw new BadRequestException(
        'Select at least one user from the selected role',
      );
    }
  }

  private async applyAudienceTargeting(
    target: AudienceTarget,
    orgId: string,
    dto: AudienceTargetDto,
    templateType?: FormTemplateType,
  ) {
    const effectiveTemplateType = templateType ?? this.getTemplateType(target);
    if (isEmergencyPlanTemplateType(effectiveTemplateType)) {
      // Always org-wide catalog form; never Specific Clients on the template.
      target.targetAudience = FormTemplateTargetAudience.USER_ROLES;
      target.targetAllEntities = true;
      target.targetEntityIds = [];
      target.userRoles = [];
      return;
    }
    if (isClientAudienceTemplateType(effectiveTemplateType)) {
      if (
        dto.targetAudience !== undefined &&
        dto.targetAudience !== FormTemplateTargetAudience.USER_ROLES &&
        dto.targetAudience !== FormTemplateTargetAudience.INDIVIDUAL_USER
      ) {
        throw new BadRequestException('Invalid target audience');
      }
      // Care Supports only may select Specific Clients.
      if (!supportsSelectableClientAudience(effectiveTemplateType)) {
        target.targetAudience = FormTemplateTargetAudience.USER_ROLES;
        target.targetAllEntities = true;
        target.targetEntityIds = [];
        target.userRoles = [];
        return;
      }
      target.targetAudience =
        dto.targetAudience ?? FormTemplateTargetAudience.USER_ROLES;

      if (
        dto.targetAllEntities === true ||
        target.targetAudience === FormTemplateTargetAudience.USER_ROLES
      ) {
        target.targetAllEntities = true;
        target.targetEntityIds = [];
      } else {
        target.targetAllEntities = false;
        target.targetEntityIds = await this.normalizeTargetClients(
          orgId,
          dto.targetEntityIds ?? [],
        );
      }
      target.userRoles = [];
      return;
    }

    if (dto.targetAudience !== undefined) {
      target.targetAudience = this.normalizeTargetAudience(dto.targetAudience);
    }

    if (dto.userRoles !== undefined) {
      target.userRoles = await this.normalizeUserRoles(dto.userRoles);
    } else if (target.userRoles.length === 0) {
      throw new BadRequestException('Please select a role');
    }

    if (target.targetAudience === FormTemplateTargetAudience.USER_ROLES) {
      target.targetAllEntities = true;
      target.targetEntityIds = [];
      return;
    }

    target.targetAllEntities = false;
    target.targetEntityIds = await this.normalizeTargetUsers(
      orgId,
      target.userRoles,
      dto.targetEntityIds ?? [],
    );
  }

  private syncTemplateAudienceFromVersion(
    template: FormTemplate,
    version: FormTemplateVersion,
  ) {
    template.targetAudience = version.targetAudience;
    template.targetAllEntities = version.targetAllEntities;
    template.targetEntityIds = [...version.targetEntityIds];
    template.userRoles = [...version.userRoles];
  }

  private async resolveRoleMetadata(roleIds: string[]): Promise<{
    roleIds: string[];
    roleSlugs: string[];
    roleNames: string[];
  }> {
    const uniqueRoleIds = Array.from(new Set(roleIds.filter(Boolean)));
    if (uniqueRoleIds.length === 0) {
      return { roleIds: [], roleSlugs: [], roleNames: [] };
    }
    const roles = await this.roleRepo.find({
      where: { id: In(uniqueRoleIds) },
    });
    return {
      roleIds: uniqueRoleIds,
      roleSlugs: roles.map((role) => role.slug).filter(Boolean),
      roleNames: roles.map((role) => role.name).filter(Boolean),
    };
  }

  private async emitFormTemplateLifecycleEvent(
    orgId: string,
    triggerType: 'DRAFT' | 'PUBLISHED',
    template: FormTemplate,
  ): Promise<void> {
    const roleMetadata = await this.resolveRoleMetadata(template.userRoles);
    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(orgId, 'FORM_TEMPLATE', triggerType, {
        templateId: template.id,
        templateVersionId: null,
        templateName: template.name,
        templateType: template.templateType,
        templateStatus: template.status,
        targetAudience: template.targetAudience,
        userRoles: roleMetadata.roleIds,
        userRoleSlugs: roleMetadata.roleSlugs,
        userRoleNames: roleMetadata.roleNames,
        targetEntityIds: template.targetEntityIds,
        publishedVersion: template.currentVersion,
        publishedAt: triggerType === 'PUBLISHED' ? new Date() : null,
      }),
    );
  }

  private async assertNameAvailable(
    orgId: string,
    name: string,
    excludeId?: string,
  ): Promise<void> {
    const query = this.templateRepo
      .createQueryBuilder('template')
      .where('template.org_id = :orgId', { orgId })
      .andWhere('lower(trim(template.name)) = lower(trim(:name))', { name })
      .andWhere('template.deleted_at IS NULL');

    if (excludeId) {
      query.andWhere('template.id != :excludeId', { excludeId });
    }

    if (await query.getExists()) {
      throw new ConflictException(DUPLICATE_TEMPLATE_NAME_MESSAGE);
    }
  }

  private isTemplateNameUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }

    const driverError = error.driverError as
      | { code?: string; constraint?: string }
      | undefined;
    return (
      driverError?.code === '23505' &&
      driverError.constraint === FORM_TEMPLATE_NAME_UNIQUE_INDEX
    );
  }

  private async saveTemplate(template: FormTemplate): Promise<FormTemplate> {
    try {
      return await this.templateRepo.save(template);
    } catch (error) {
      if (this.isTemplateNameUniqueViolation(error)) {
        throw new ConflictException(DUPLICATE_TEMPLATE_NAME_MESSAGE);
      }
      throw error;
    }
  }

  async create(
    orgId: string,
    userId: string,
    roleId: string | null | undefined,
    role: string | null | undefined,
    dto: CreateFormTemplateDto,
  ) {
    const org = requireOrgId(orgId);
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Please enter a template name');
    }
    await this.assertNameAvailable(org, name);
    const folder = await this.requireAccessibleFolder(
      org,
      dto.folderId,
      roleId,
      role,
    );
    const entity = this.templateRepo.create({
      orgId: org,
      name,
      description: dto.description ?? null,
      folderId: folder.id,
      entityScope: null,
      templateType: this.normalizeTemplateType(dto.templateType),
      targetAllEntities: true,
      targetAudience: this.normalizeTargetAudience(dto.targetAudience),
      targetEntityIds: [],
      userRoles: [],
      status: FormTemplateStatus.DRAFT,
      currentVersion: 0,
      draftSchema: dto.draftSchema ?? { fields: [] },
      createdById: userId,
    });
    await this.applyAudienceTargeting(entity, org, dto, entity.templateType);
    const saved = await this.saveTemplate(entity);
    await this.emitFormTemplateLifecycleEvent(org, 'DRAFT', saved);
    return successResponse(saved, 'Form template created');
  }

  async update(
    orgId: string,
    id: string,
    dto: UpdateFormTemplateDto,
    roleId?: string | null,
    role?: string | null,
  ) {
    const org = requireOrgId(orgId);
    const template = await this.requireTemplate(org, id);
    if (template.status === FormTemplateStatus.RETIRED) {
      throw new BadRequestException('Cannot update a retired template');
    }

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Please enter a template name');
      }
      if (
        normalizeTemplateName(name) !== normalizeTemplateName(template.name)
      ) {
        await this.assertNameAvailable(org, name, template.id);
      }
      template.name = name;
    }
    if (dto.description !== undefined) template.description = dto.description;
    if (dto.templateType !== undefined) {
      template.templateType = this.normalizeTemplateType(dto.templateType);
      template.userRoles = [];
      if (template.targetAudience === FormTemplateTargetAudience.USER_ROLES) {
        template.targetAllEntities = true;
        template.targetEntityIds = [];
      }
    }
    if (dto.folderId !== undefined) {
      const folder = await this.requireAccessibleFolder(
        org,
        dto.folderId,
        roleId,
        role,
      );
      template.folderId = folder.id;
    }
    if (
      dto.targetAudience !== undefined ||
      dto.userRoles !== undefined ||
      dto.targetAllEntities !== undefined ||
      dto.targetEntityIds !== undefined
    ) {
      await this.applyAudienceTargeting(
        template,
        org,
        dto,
        template.templateType,
      );
    }

    if (template.status === FormTemplateStatus.DRAFT) {
      if (dto.draftSchema !== undefined) template.draftSchema = dto.draftSchema;
      const saved = await this.saveTemplate(template);
      await this.emitFormTemplateLifecycleEvent(org, 'DRAFT', saved);
      return successResponse(saved, 'Form template updated');
    }

    if (template.status === FormTemplateStatus.PUBLISHED) {
      const draftVer = await this.versionRepo.findOne({
        where: {
          templateId: template.id,
          status: FormTemplateVersionStatus.DRAFT,
        },
      });
      if (!draftVer) {
        throw new BadRequestException(
          'Template is published; create a new version first',
        );
      }
      if (dto.draftSchema !== undefined) {
        draftVer.schema = dto.draftSchema;
        await this.versionRepo.save(draftVer);
      }
      const saved = await this.saveTemplate(template);
      await this.emitFormTemplateLifecycleEvent(org, 'DRAFT', saved);
      return successResponse(saved, 'Form template updated');
    }

    const saved = await this.saveTemplate(template);
    await this.emitFormTemplateLifecycleEvent(org, 'DRAFT', saved);
    return successResponse(saved, 'Form template updated');
  }

  async publish(orgId: string, userId: string, id: string, notes?: string) {
    const org = requireOrgId(orgId);
    const result = await this.templateRepo.manager.transaction(async (em) => {
      const template = await em.findOne(FormTemplate, {
        where: { id, orgId: org },
      });
      if (!template) {
        throw new NotFoundException('Form template not found');
      }

      if (template.status === FormTemplateStatus.DRAFT) {
        await this.assertPublishAudience(
          org,
          template,
          em,
          template.templateType,
        );
        if (!isDraftSchemaValid(template.draftSchema)) {
          throw new BadRequestException(
            'draftSchema must be an object with a "fields" array containing valid field objects',
          );
        }
        const schemaToPublish = template.draftSchema;
        validatePublishableSchema(schemaToPublish);
        const nextVersion = template.currentVersion + 1;

        const ver = em.create(FormTemplateVersion, {
          templateId: template.id,
          version: nextVersion,
          schema: schemaToPublish,
          targetAudience: template.targetAudience,
          targetAllEntities: template.targetAllEntities,
          targetEntityIds: [...template.targetEntityIds],
          userRoles: [...template.userRoles],
          status: FormTemplateVersionStatus.PUBLISHED,
          notes: normalizeVersionNotes(notes) ?? null,
          publishedById: userId,
          createdById: userId,
          publishedAt: new Date(),
        });
        await em.save(ver);
        template.currentVersion = nextVersion;
        template.status = FormTemplateStatus.PUBLISHED;
        template.draftSchema = null;
        await em.save(template);

        return template;
      }

      if (template.status === FormTemplateStatus.PUBLISHED) {
        const draftVer = await em.findOne(FormTemplateVersion, {
          where: {
            templateId: template.id,
            status: FormTemplateVersionStatus.DRAFT,
          },
        });
        if (!draftVer) {
          throw new BadRequestException('No draft version to publish');
        }
        if (!isDraftSchemaValid(draftVer.schema)) {
          throw new BadRequestException(
            'Draft version schema must have a "fields" array with valid field objects',
          );
        }
        await this.assertPublishAudience(
          org,
          draftVer,
          em,
          template.templateType,
        );
        validatePublishableSchema(draftVer.schema);

        await this.retireOtherPublishedVersions(em, template.id, draftVer.id);

        draftVer.status = FormTemplateVersionStatus.PUBLISHED;
        draftVer.publishedById = userId;
        draftVer.publishedAt = new Date();
        const normalizedNotes = normalizeVersionNotes(notes);
        if (normalizedNotes !== undefined) draftVer.notes = normalizedNotes;
        await em.save(draftVer);

        template.currentVersion = draftVer.version;
        this.syncTemplateAudienceFromVersion(template, draftVer);
        await em.save(template);

        return template;
      }

      throw new BadRequestException(
        'Only draft or published templates with a draft version can be published',
      );
    });

    if (result.templateType === FormTemplateType.CARE_PLAN) {
      try {
        await this.actionItemService.createCarePlanVersionUpdateAlerts({
          orgId: org,
          templateId: result.id,
          templateName: result.name,
          publishedVersion: result.currentVersion,
        });
      } catch {
        // Alert creation should not block successful publish.
      }
      try {
        await this.actionItemService.resolveCarePlanRenewalTasks({
          orgId: org,
          templateId: result.id,
        });
      } catch {
        // Renewal task resolution should not block successful publish.
      }
    }

    await this.emitFormTemplateLifecycleEvent(org, 'PUBLISHED', result);
    await this.notifyPublishedFormRecipients(org, result);

    return successResponse(result, 'Form template published');
  }

  private async notifyPublishedFormRecipients(
    orgId: string,
    template: FormTemplate,
  ): Promise<void> {
    if (template.templateType !== FormTemplateType.GENERIC_FORM) {
      return;
    }

    const recipientIds = await this.resolvePublishedFormRecipientIds(
      orgId,
      template,
    );
    if (recipientIds.length === 0) {
      return;
    }

    await this.notificationService.saveAndEmitBulkNotifications(
      recipientIds.map((userId) => ({
        userId,
        event: NotificatinEvent.FORM_ASSIGNED,
        title: 'New Form Available',
        message: withFormDeepLink(
          buildFormAssignedNotificationMessage(template.name),
          template.id,
        ),
        channel: formNotificationChannel(template.id),
        status: NotificationStatus.UNREAD,
      })),
    );
  }

  private async resolvePublishedFormRecipientIds(
    orgId: string,
    template: FormTemplate,
  ): Promise<string[]> {
    if (
      template.targetAudience === FormTemplateTargetAudience.INDIVIDUAL_USER
    ) {
      return [...new Set(template.targetEntityIds)];
    }

    if (template.userRoles.length === 0) {
      return [];
    }

    const users = await this.userRepo
      .createQueryBuilder('user')
      .innerJoin('user.userOrgs', 'userOrg')
      .where('userOrg.orgId = :orgId', { orgId })
      .andWhere('user.roleId IN (:...roleIds)', {
        roleIds: template.userRoles,
      })
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('user.deletedAt IS NULL')
      .select(['user.id'])
      .getMany();

    return users.map((user) => user.id);
  }

  /**
   * Create a new DRAFT version row under the same template, copying the
   * last published version's schema. Does NOT create a new template.
   */
  async createNewVersion(orgId: string, userId: string, id: string) {
    const org = requireOrgId(orgId);

    return this.templateRepo.manager.transaction(async (em) => {
      const template = await em.findOne(FormTemplate, {
        where: { id, orgId: org },
      });
      if (!template) {
        throw new NotFoundException('Form template not found');
      }
      if (template.currentVersion < 1) {
        throw new BadRequestException(
          'Template has no published version to copy',
        );
      }

      const existingDraft = await em.findOne(FormTemplateVersion, {
        where: {
          templateId: template.id,
          status: FormTemplateVersionStatus.DRAFT,
        },
      });
      if (existingDraft) {
        throw new BadRequestException(
          'A draft version already exists for this template',
        );
      }

      const latestPublished = await em.findOne(FormTemplateVersion, {
        where: {
          templateId: template.id,
          version: template.currentVersion,
        },
      });
      if (!latestPublished || !isDraftSchemaValid(latestPublished.schema)) {
        throw new NotFoundException('Published version schema not found');
      }

      const schemaCopy = JSON.parse(
        JSON.stringify(latestPublished.schema),
      ) as FormTemplateSchema;

      const nextVersion = await this.getNextVersionNumber(template.id, em);

      const draftVersion = em.create(FormTemplateVersion, {
        templateId: template.id,
        version: nextVersion,
        schema: schemaCopy,
        targetAudience: template.targetAudience,
        targetAllEntities: template.targetAllEntities,
        targetEntityIds: [...template.targetEntityIds],
        userRoles: [...template.userRoles],
        status: FormTemplateVersionStatus.DRAFT,
        createdById: userId,
      });
      const saved = await em.save(draftVersion);

      return successResponse(
        { template, draftVersion: saved },
        'New draft version created',
      );
    });
  }

  async retire(orgId: string, id: string) {
    const org = requireOrgId(orgId);

    return this.templateRepo.manager.transaction(async (em) => {
      const template = await em.findOne(FormTemplate, {
        where: { id, orgId: org },
      });
      if (!template) {
        throw new NotFoundException('Form template not found');
      }
      if (template.status !== FormTemplateStatus.PUBLISHED) {
        throw new BadRequestException(
          'Only published templates can be retired',
        );
      }

      const existingDraft = await em.findOne(FormTemplateVersion, {
        where: {
          templateId: template.id,
          status: FormTemplateVersionStatus.DRAFT,
        },
      });
      if (existingDraft) {
        throw new BadRequestException(
          'Cannot retire a template with an unpublished draft version. Publish or discard the draft first.',
        );
      }

      const publishedVer = await em.findOne(FormTemplateVersion, {
        where: {
          templateId: template.id,
          version: template.currentVersion,
          status: FormTemplateVersionStatus.PUBLISHED,
        },
      });
      if (publishedVer) {
        publishedVer.status = FormTemplateVersionStatus.RETIRED;
        await em.save(publishedVer);
      }

      template.status = FormTemplateStatus.RETIRED;
      await em.save(template);

      return successResponse(template, 'Form template retired');
    });
  }

  async getVersions(orgId: string, id: string) {
    const org = requireOrgId(orgId);
    await this.requireTemplate(org, id);
    const rows = await this.versionRepo.find({
      where: { templateId: id },
      order: { version: 'ASC' },
      relations: ['publishedBy', 'createdBy'],
    });
    return successResponse(rows, 'Form template versions');
  }

  async getVersion(orgId: string, id: string, version: number) {
    const org = requireOrgId(orgId);
    await this.requireTemplate(org, id);
    const row = await this.versionRepo.findOne({
      where: { templateId: id, version },
      relations: ['publishedBy', 'createdBy'],
    });
    if (!row) {
      throw new NotFoundException('Version not found');
    }
    return successResponse(row, 'Form template version');
  }

  /**
   * Returns a renderable snapshot of one version for the preview page:
   * the schema (each field flagged `supported`), its status, notes and the
   * template context. Unknown field types are reported, never rejected.
   */
  async getVersionSnapshot(orgId: string, id: string, version: number) {
    const org = requireOrgId(orgId);
    const template = await this.requireTemplate(org, id);
    const row = await this.versionRepo.findOne({
      where: { templateId: id, version },
      relations: ['publishedBy', 'createdBy'],
    });
    if (!row) {
      throw new NotFoundException('Version not found');
    }
    return successResponse(
      {
        templateId: template.id,
        templateName: template.name,
        templateDescription: template.description,
        templateType: template.templateType,
        templateStatus: template.status,
        currentVersion: template.currentVersion,
        versionId: row.id,
        version: row.version,
        status: row.status,
        notes: row.notes,
        isCurrent:
          row.status === FormTemplateVersionStatus.PUBLISHED &&
          row.version === template.currentVersion,
        targetAudience: row.targetAudience,
        targetAllEntities: row.targetAllEntities,
        targetEntityIds: row.targetEntityIds,
        userRoles: row.userRoles,
        schema: annotateSchemaFieldSupport(row.schema),
        unsupportedFields: findUnsupportedFields(row.schema),
        createdBy: row.createdBy,
        publishedBy: row.publishedBy,
        publishedAt: row.publishedAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
      'Form template version snapshot',
    );
  }

  /**
   * Discards (hard deletes) a draft version. Published and retired versions
   * cannot be deleted because submissions may reference them.
   */
  async discardDraftVersion(orgId: string, id: string, version: number) {
    const org = requireOrgId(orgId);
    await this.requireTemplate(org, id);
    const ver = await this.versionRepo.findOne({
      where: { templateId: id, version },
    });
    if (!ver) {
      throw new NotFoundException('Version not found');
    }
    if (!canDiscardVersion(ver.status)) {
      throw new BadRequestException('Only draft versions can be discarded');
    }
    await this.versionRepo.delete({ id: ver.id });
    return successResponse(
      { id: ver.id, templateId: id, version: ver.version },
      'Draft version discarded',
    );
  }

  /**
   * Keeps the "one published version per template" invariant: retires every
   * PUBLISHED version of the template other than `keepVersionId`.
   */
  private async retireOtherPublishedVersions(
    em: EntityManager,
    templateId: string,
    keepVersionId: string,
  ): Promise<void> {
    const published = await em.find(FormTemplateVersion, {
      where: { templateId, status: FormTemplateVersionStatus.PUBLISHED },
    });
    for (const row of published) {
      if (row.id === keepVersionId) continue;
      row.status = FormTemplateVersionStatus.RETIRED;
      await em.save(row);
    }
  }

  async updateVersion(
    orgId: string,
    id: string,
    version: number,
    dto: UpdateVersionDto,
  ) {
    const org = requireOrgId(orgId);
    const template = await this.requireTemplate(org, id);
    const ver = await this.versionRepo.findOne({
      where: { templateId: id, version },
    });
    if (!ver) {
      throw new NotFoundException('Version not found');
    }
    if (ver.status !== FormTemplateVersionStatus.DRAFT) {
      throw new BadRequestException('Only draft versions can be updated');
    }
    if (dto.draftSchema !== undefined) {
      ver.schema = dto.draftSchema;
    }
    if (dto.notes !== undefined) {
      ver.notes = normalizeVersionNotes(dto.notes) ?? null;
    }
    if (
      dto.targetAudience !== undefined ||
      dto.userRoles !== undefined ||
      dto.targetAllEntities !== undefined ||
      dto.targetEntityIds !== undefined
    ) {
      await this.applyAudienceTargeting(ver, org, dto, template.templateType);
    }
    const saved = await this.versionRepo.save(ver);
    return successResponse(saved, 'Version updated');
  }

  async publishVersion(
    orgId: string,
    userId: string,
    id: string,
    version: number,
    notes?: string,
  ) {
    const org = requireOrgId(orgId);
    const result = await this.templateRepo.manager.transaction(async (em) => {
      const template = await em.findOne(FormTemplate, {
        where: { id, orgId: org },
      });
      if (!template) {
        throw new NotFoundException('Form template not found');
      }

      const ver = await em.findOne(FormTemplateVersion, {
        where: { templateId: id, version },
      });
      if (!ver) {
        throw new NotFoundException('Version not found');
      }
      if (ver.status !== FormTemplateVersionStatus.DRAFT) {
        throw new BadRequestException('Only draft versions can be published');
      }
      await this.assertPublishAudience(org, ver, em, template.templateType);
      if (!isDraftSchemaValid(ver.schema)) {
        throw new BadRequestException(
          'Draft version schema must have a "fields" array with valid field objects',
        );
      }
      validatePublishableSchema(ver.schema);

      await this.retireOtherPublishedVersions(em, template.id, ver.id);

      ver.status = FormTemplateVersionStatus.PUBLISHED;
      ver.publishedById = userId;
      ver.publishedAt = new Date();
      const normalizedNotes = normalizeVersionNotes(notes);
      if (normalizedNotes !== undefined) ver.notes = normalizedNotes;
      await em.save(ver);

      template.currentVersion = ver.version;
      template.status = FormTemplateStatus.PUBLISHED;
      template.draftSchema = null;
      this.syncTemplateAudienceFromVersion(template, ver);
      await em.save(template);

      return template;
    });

    if (result.templateType === FormTemplateType.CARE_PLAN) {
      try {
        await this.actionItemService.createCarePlanVersionUpdateAlerts({
          orgId: org,
          templateId: result.id,
          templateName: result.name,
          publishedVersion: result.currentVersion,
        });
      } catch {
        // Alert creation should not block successful publish.
      }
      try {
        await this.actionItemService.resolveCarePlanRenewalTasks({
          orgId: org,
          templateId: result.id,
        });
      } catch {
        // Renewal task resolution should not block successful publish.
      }
    }

    await this.emitFormTemplateLifecycleEvent(org, 'PUBLISHED', result);

    return successResponse(result, 'Version published');
  }

  async moveToFolder(
    orgId: string,
    templateId: string,
    folderId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const org = requireOrgId(orgId);
    await this.requireTemplate(org, templateId);
    const folder = await this.requireAccessibleFolder(
      org,
      folderId,
      roleId,
      role,
    );
    await this.templateRepo.update(
      { id: templateId, orgId: org },
      { folderId: folder.id },
    );
    const template = await this.requireTemplate(org, templateId);
    return successResponse(template, 'Form template moved');
  }

  async bulkMoveToFolder(
    orgId: string,
    templateIds: string[],
    folderId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const org = requireOrgId(orgId);
    const uniqueIds = Array.from(new Set(templateIds));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Select at least one template');
    }

    return this.templateRepo.manager.transaction(async (em) => {
      const folder = await this.requireAccessibleFolder(
        org,
        folderId,
        roleId,
        role,
      );
      const templates = await em.find(FormTemplate, {
        where: { id: In(uniqueIds), orgId: org },
      });
      if (templates.length !== uniqueIds.length) {
        throw new NotFoundException('One or more form templates not found');
      }
      await em.update(
        FormTemplate,
        { id: In(uniqueIds), orgId: org },
        { folderId: folder.id },
      );
      return successResponse(
        { movedCount: uniqueIds.length },
        'Form templates moved',
      );
    });
  }

  private async requireTemplate(
    orgId: string,
    id: string,
  ): Promise<FormTemplate> {
    const template = await this.templateRepo.findOne({
      where: { id, orgId },
    });
    if (!template) {
      throw new NotFoundException('Form template not found');
    }
    return template;
  }

  private async getNextVersionNumber(
    templateId: string,
    em?: import('typeorm').EntityManager,
  ): Promise<number> {
    const repo = em ? em.getRepository(FormTemplateVersion) : this.versionRepo;
    const result = await repo
      .createQueryBuilder('v')
      .select('MAX(v.version)', 'maxVer')
      .where('v.templateId = :templateId', { templateId })
      .getRawOne();
    return Number(result?.maxVer ?? 0) + 1;
  }
}
