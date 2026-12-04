import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { IsNull, Repository } from 'typeorm';
import { Roles } from '@common/constants';
import { successResponse } from '@common/utils';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import {
  FormTemplate,
  FormTemplateStatus,
  FormTemplateTargetAudience,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';
import {
  FormTemplateVersion,
  FormTemplateVersionStatus,
} from '@modules/form-template/entities/form-template-version.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  FormSubmission,
  FormSubmissionStatus,
} from './entities/form-submission.entity';
import { CreateFormSubmissionDto } from './dto/create-form-submission.dto';
import { ListFormSubmissionsDto } from './dto/list-form-submissions.dto';
import type {
  FormField,
  FormSubmissionData,
  FormTemplateSchema,
} from '@modules/form-template/form-template.types';
import { isSupportedFormFieldType } from '@modules/form-template/utils/form-template-version.util';

const DISPLAY_ONLY_FIELD_TYPES = new Set(['section_header', 'instructions']);
const ADMIN_FORM_ROLES = new Set<string>([Roles.ADMIN, Roles.SUPERADMIN]);

function canUserAccessTemplate(
  template: FormTemplate,
  userId: string | null,
  roleId?: string,
) {
  if (template.targetAudience === FormTemplateTargetAudience.INDIVIDUAL_USER) {
    return (
      !!roleId &&
      template.userRoles.includes(roleId) &&
      !!userId &&
      template.targetEntityIds.includes(userId)
    );
  }

  return !!roleId && template.userRoles.includes(roleId);
}

function isEmptyValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

function getOptionValue(option: string | { label: string; value: string }) {
  return typeof option === 'string' ? option : option.value;
}

function isDateValue(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && value === date.toISOString().slice(0, 10)
  );
}

function isTimeValue(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function getFilesByField(files: Express.Multer.File[]) {
  return files.reduce((acc, file) => {
    const current = acc.get(file.fieldname) ?? [];
    current.push(file);
    acc.set(file.fieldname, current);
    return acc;
  }, new Map<string, Express.Multer.File[]>());
}

function getStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function getAcceptTokens(accept?: string) {
  return (accept ?? '')
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

function fileMatchesAccept(
  file: Pick<Express.Multer.File, 'originalname' | 'mimetype'>,
  accept?: string,
) {
  const tokens = getAcceptTokens(accept);
  if (tokens.length === 0) return true;

  const originalName = file.originalname.toLowerCase();
  const mimeType = file.mimetype.toLowerCase();

  return tokens.some((token) => {
    if (token.startsWith('.')) return originalName.endsWith(token);
    if (token.endsWith('/*')) return mimeType.startsWith(token.slice(0, -1));
    return mimeType === token;
  });
}

function fileRecordMatchesAccept(file: FileRecord, accept?: string) {
  return fileMatchesAccept(
    {
      originalname: file.originalFilename,
      mimetype: file.mimeType ?? '',
    },
    accept,
  );
}

function validateTextField(field: FormField, value: unknown, errors: string[]) {
  if (typeof value !== 'string') {
    errors.push(`${field.label} must be text`);
    return;
  }
  if (
    field.validations?.minLength !== undefined &&
    value.length < field.validations.minLength
  ) {
    errors.push(
      `${field.label} must be at least ${field.validations.minLength} characters`,
    );
  }
  if (
    field.validations?.maxLength !== undefined &&
    value.length > field.validations.maxLength
  ) {
    errors.push(
      `${field.label} must be at most ${field.validations.maxLength} characters`,
    );
  }
}

function validateNumberField(
  field: FormField,
  value: unknown,
  errors: string[],
) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    errors.push(`${field.label} must be a number`);
    return;
  }
  if (field.validations?.min !== undefined && value < field.validations.min) {
    errors.push(`${field.label} must be at least ${field.validations.min}`);
  }
  if (field.validations?.max !== undefined && value > field.validations.max) {
    errors.push(`${field.label} must be at most ${field.validations.max}`);
  }
}

function validateOptionField(
  field: FormField,
  value: unknown,
  errors: string[],
) {
  const allowed = new Set((field.options ?? []).map(getOptionValue));

  if (field.type === 'checkbox' || field.appearance?.selectMultiple) {
    if (!Array.isArray(value)) {
      errors.push(`${field.label} must contain one or more selections`);
      return;
    }
    if (
      value.some((entry) => typeof entry !== 'string' || !allowed.has(entry))
    ) {
      errors.push(`${field.label} contains an invalid option`);
    }
    return;
  }

  if (typeof value !== 'string') {
    errors.push(`${field.label} must be a selected option`);
    return;
  }
  if (!allowed.has(value)) {
    errors.push(`${field.label} contains an invalid option`);
  }
}

function validateDateField(field: FormField, value: unknown, errors: string[]) {
  if (typeof value !== 'string' || !isDateValue(value)) {
    errors.push(`${field.label} must be a valid date`);
    return;
  }
  if (field.validations?.minDate && value < field.validations.minDate) {
    errors.push(
      `${field.label} must be on or after ${field.validations.minDate}`,
    );
  }
  if (field.validations?.maxDate && value > field.validations.maxDate) {
    errors.push(
      `${field.label} must be on or before ${field.validations.maxDate}`,
    );
  }
}

function validateTimeField(field: FormField, value: unknown, errors: string[]) {
  if (typeof value !== 'string' || !isTimeValue(value)) {
    errors.push(`${field.label} must be a valid time`);
    return;
  }
  if (field.validations?.minTime && value < field.validations.minTime) {
    errors.push(
      `${field.label} must be at or after ${field.validations.minTime}`,
    );
  }
  if (field.validations?.maxTime && value > field.validations.maxTime) {
    errors.push(
      `${field.label} must be at or before ${field.validations.maxTime}`,
    );
  }
  if (field.validations?.timeStep) {
    const [hours, minutes] = value.split(':').map(Number);
    const totalMinutes = hours * 60 + minutes;
    if (totalMinutes % field.validations.timeStep !== 0) {
      errors.push(
        `${field.label} must align to ${field.validations.timeStep} minute intervals`,
      );
    }
  }
}

@Injectable()
export class FormSubmissionService {
  constructor(
    @InjectRepository(FormSubmission)
    private readonly submissionRepo: Repository<FormSubmission>,
    @InjectRepository(FormTemplate)
    private readonly templateRepo: Repository<FormTemplate>,
    @InjectRepository(FormTemplateVersion)
    private readonly versionRepo: Repository<FormTemplateVersion>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    private readonly filesService: FilesService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async findAll(orgId: string, filters: ListFormSubmissionsDto) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const skip = (page - 1) * limit;
    const all = filters.all === true;

    const where: Record<string, unknown> = { orgId };
    if (filters.templateId) where.templateId = filters.templateId;
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.status) where.status = filters.status;

    const [rows, total] = await this.submissionRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      relations: ['template', 'templateVersion', 'submittedBy'],
      ...(all ? {} : { skip, take: limit }),
    });

    return successResponse(
      {
        data: rows,
        total,
        ...(all ? {} : { page, limit, hasMore: skip + rows.length < total }),
      },
      'Form submissions',
    );
  }

  async findOne(orgId: string, id: string) {
    const row = await this.submissionRepo.findOne({
      where: { id, orgId },
      relations: ['template', 'templateVersion', 'submittedBy'],
    });
    if (!row) {
      throw new NotFoundException('Form submission not found');
    }
    return successResponse(row, 'Form submission');
  }

  async findClientCarePlans(orgId: string, clientId: string) {
    const client = await this.patientRepo.findOne({
      where: { id: clientId, orgId },
      select: ['id'],
    });
    if (!client) {
      throw new NotFoundException('Client not found');
    }

    const rows = await this.submissionRepo
      .createQueryBuilder('submission')
      .leftJoinAndSelect('submission.template', 'template')
      .leftJoinAndSelect('submission.templateVersion', 'templateVersion')
      .leftJoinAndSelect('submission.submittedBy', 'submittedBy')
      .where('submission.org_id = :orgId', { orgId })
      .andWhere('submission.entity_type = :entityType', {
        entityType: 'CLIENT',
      })
      .andWhere('submission.entity_id = :clientId', { clientId })
      .andWhere('template.template_type = :templateType', {
        templateType: FormTemplateType.CARE_PLAN,
      })
      .orderBy('submission.created_at', 'DESC')
      .getMany();

    return successResponse(rows, 'Client care plans');
  }

  async findDspClientCarePlans(orgId: string, dspId: string, clientId: string) {
    const assignment = await this.caregiverPatientRepo.findOne({
      where: { userId: dspId, clientId },
      select: ['id'],
      withDeleted: false,
    });
    if (!assignment) {
      throw new NotFoundException('Client not found');
    }

    return this.findClientCarePlans(orgId, clientId);
  }

  async findMySubmission(
    orgId: string,
    userId: string,
    roleId: string,
    templateId: string,
    templateVersionId: string,
  ) {
    const template = await this.templateRepo.findOne({
      where: {
        id: templateId,
        orgId,
        status: FormTemplateStatus.PUBLISHED,
      },
    });
    if (!template) {
      throw new NotFoundException('Form template not found');
    }
    if (!canUserAccessTemplate(template, userId, roleId)) {
      throw new NotFoundException('Form template not found');
    }

    const submission = await this.submissionRepo.findOne({
      where: {
        orgId,
        templateId,
        templateVersionId,
        submittedById: userId,
      },
      relations: ['template', 'templateVersion', 'submittedBy'],
      order: { createdAt: 'DESC' },
    });

    return successResponse(submission ?? null, 'Form submission');
  }

  private async validateFileUploadField(params: {
    field: FormField;
    value: unknown;
    uploadedFiles: Express.Multer.File[];
    orgId: string;
    errors: string[];
  }) {
    const { field, value, uploadedFiles, orgId, errors } = params;
    if (value !== undefined && !Array.isArray(value)) {
      errors.push(`${field.label} must contain uploaded file IDs`);
      return;
    }

    const existingFileIds = getStringArray(value);
    if (Array.isArray(value) && existingFileIds.length !== value.length) {
      errors.push(`${field.label} must contain uploaded file IDs`);
      return;
    }

    const existingFiles = await Promise.all(
      existingFileIds.map(async (fileId) => {
        try {
          return await this.filesService.findOneForOrg(fileId, orgId);
        } catch {
          errors.push(`${field.label} contains an invalid uploaded file`);
          return null;
        }
      }),
    );
    const validExistingFiles = existingFiles.filter(
      (file): file is FileRecord => file !== null,
    );

    const fileCount = validExistingFiles.length + uploadedFiles.length;
    if (field.required && fileCount === 0) {
      errors.push(`${field.label} is required`);
      return;
    }
    if (fileCount === 0) return;

    if (
      field.validations?.maxFiles !== undefined &&
      fileCount > field.validations.maxFiles
    ) {
      errors.push(
        `${field.label} can include at most ${field.validations.maxFiles} files`,
      );
    }

    const maxBytes =
      field.validations?.maxFileSizeMb !== undefined
        ? field.validations.maxFileSizeMb * 1024 * 1024
        : undefined;
    if (
      maxBytes !== undefined &&
      (uploadedFiles.some((file) => file.size > maxBytes) ||
        validExistingFiles.some((file) => file.byteSize > maxBytes))
    ) {
      errors.push(
        `${field.label} files must be ${field.validations?.maxFileSizeMb} MB or smaller`,
      );
    }

    if (
      uploadedFiles.some(
        (file) => !fileMatchesAccept(file, field.validations?.accept),
      ) ||
      validExistingFiles.some(
        (file) => !fileRecordMatchesAccept(file, field.validations?.accept),
      )
    ) {
      errors.push(`${field.label} contains a disallowed file type`);
    }
  }

  private async validateSubmissionData(params: {
    schema: FormTemplateSchema;
    data: FormSubmissionData;
    filesByField: Map<string, Express.Multer.File[]>;
    orgId: string;
  }) {
    const { schema, data, filesByField, orgId } = params;
    const errors: string[] = [];
    const fileFieldIds = new Set(
      schema.fields
        .filter((field) => field.type === 'file_upload')
        .map((field) => field.id),
    );

    for (const fieldName of filesByField.keys()) {
      if (!fileFieldIds.has(fieldName)) {
        errors.push(`Files were uploaded for unknown file field ${fieldName}`);
      }
    }

    for (const field of schema.fields) {
      if (DISPLAY_ONLY_FIELD_TYPES.has(field.type)) continue;
      // Unknown field types cannot be rendered or answered, so they are
      // never required and never validated.
      if (!isSupportedFormFieldType(field.type)) continue;

      const value = data[field.id];
      if (field.type === 'file_upload') {
        await this.validateFileUploadField({
          field,
          value,
          uploadedFiles: filesByField.get(field.id) ?? [],
          orgId,
          errors,
        });
        continue;
      }

      if (field.required && isEmptyValue(value)) {
        errors.push(`${field.label} is required`);
        continue;
      }
      if (isEmptyValue(value)) continue;

      switch (field.type) {
        case 'text':
        case 'textarea':
        case 'signature':
          validateTextField(field, value, errors);
          break;
        case 'number':
          validateNumberField(field, value, errors);
          break;
        case 'checkbox':
        case 'radio':
        case 'select':
          validateOptionField(field, value, errors);
          break;
        case 'date':
          validateDateField(field, value, errors);
          break;
        case 'time':
          validateTimeField(field, value, errors);
          break;
        default:
          break;
      }
    }

    if (errors.length > 0) {
      throw new BadRequestException({
        message: 'Form submission validation failed',
        errors,
      });
    }
  }

  private async normalizeSubmissionFiles(params: {
    orgId: string;
    userId: string | null;
    submissionId: string;
    data: FormSubmissionData;
    schema: FormTemplateSchema;
    files: Express.Multer.File[];
  }) {
    const { orgId, userId, submissionId, data, schema, files } = params;
    if (files.length === 0) return data;

    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: userId,
      relatedEntityType: FileRelatedEntityType.FORM_SUBMISSION,
      relatedEntityId: submissionId,
      files,
      profile: 'documentsAndImages',
      documentType: 'Form Submission',
      tags: ['form-submission'],
    });
    const normalizedData: FormSubmissionData = { ...data };
    const savedByField = new Map<string, string[]>();

    files.forEach((file, index) => {
      const fileIds = savedByField.get(file.fieldname) ?? [];
      fileIds.push(saved[index].id);
      savedByField.set(file.fieldname, fileIds);
    });

    for (const field of schema.fields) {
      if (field.type !== 'file_upload') continue;
      const savedIds = savedByField.get(field.id) ?? [];
      if (savedIds.length === 0) continue;
      normalizedData[field.id] = [
        ...getStringArray(normalizedData[field.id]),
        ...savedIds,
      ];
    }

    return normalizedData;
  }

  async update(
    orgId: string,
    id: string,
    dto: { data: FormSubmissionData; status?: FormSubmissionStatus },
    files: Express.Multer.File[] = [],
    context: { userId?: string; role?: string; roleId?: string } = {},
  ) {
    const existing = await this.submissionRepo.findOne({
      where: { id, orgId },
      relations: ['template', 'templateVersion'],
    });
    if (!existing) {
      throw new NotFoundException('Form submission not found');
    }

    const actorRole = context.role?.toUpperCase();
    const isOwner =
      !!context.userId && existing.submittedById === context.userId;
    const isSuperAdmin = actorRole === Roles.SUPERADMIN;

    if (isOwner) {
      if (existing.status === FormSubmissionStatus.SUBMITTED) {
        throw new BadRequestException(
          'Submitted forms cannot be edited. View your submission instead.',
        );
      }
    } else if (!isSuperAdmin) {
      throw new NotFoundException('Form submission not found');
    }

    const nextStatus = dto.status ?? FormSubmissionStatus.SUBMITTED;
    const filesByField = getFilesByField(files);
    const mergedData: FormSubmissionData = { ...existing.data, ...dto.data };

    if (nextStatus === FormSubmissionStatus.SUBMITTED) {
      await this.validateSubmissionData({
        schema: existing.templateVersion.schema,
        data: mergedData,
        filesByField,
        orgId,
      });
    }

    const normalizedData = await this.normalizeSubmissionFiles({
      orgId,
      userId: existing.submittedById,
      submissionId: existing.id,
      data: mergedData,
      schema: existing.templateVersion.schema,
      files,
    });
    existing.data = normalizedData;
    existing.status = nextStatus;
    existing.submittedAt =
      nextStatus === FormSubmissionStatus.SUBMITTED ? new Date() : null;

    const saved = await this.submissionRepo.save(existing);

    // Emit business event for form/care-plan update
    const isCarePlan =
      existing.template?.templateType === FormTemplateType.CARE_PLAN;
    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        orgId,
        isCarePlan ? 'CARE_PLAN' : 'FORM_SUBMISSION',
        isCarePlan ? 'UPDATE' : 'SUBMITTED',
        {
          submissionId: saved.id,
          templateId: saved.templateId,
          templateVersionId: saved.templateVersionId,
          templateType: existing.template?.templateType ?? null,
          entityType: saved.entityType,
          entityId: saved.entityId,
          submittedById: saved.submittedById,
          status: saved.status,
        },
      ),
    );

    return successResponse(saved, 'Form submission updated');
  }

  async softDelete(orgId: string, id: string) {
    const existing = await this.submissionRepo.findOne({
      where: { id, orgId },
      select: ['id'],
    });
    if (!existing) {
      throw new NotFoundException('Form submission not found');
    }

    await this.submissionRepo.softDelete({ id, orgId });
    return successResponse({ id }, 'Form submission deleted');
  }

  async create(
    orgId: string | null,
    userId: string | null,
    dto: CreateFormSubmissionDto,
    files: Express.Multer.File[] = [],
    context: { role?: string; roleId?: string } = {},
  ) {
    const template = await this.templateRepo.findOne({
      where: orgId ? { id: dto.templateId, orgId } : { id: dto.templateId },
    });
    if (!template) {
      throw new NotFoundException('Form template not found');
    }
    const submissionOrgId = orgId ?? template.orgId;
    if (template.status !== FormTemplateStatus.PUBLISHED) {
      throw new BadRequestException(
        'Submissions are only allowed for published templates',
      );
    }
    const actorRole = context.role?.toUpperCase();
    const isSuperAdmin = actorRole === Roles.SUPERADMIN;
    const requiresAssignment =
      template.templateType === FormTemplateType.GENERIC_FORM ||
      !actorRole ||
      !ADMIN_FORM_ROLES.has(actorRole);
    if (
      !isSuperAdmin &&
      requiresAssignment &&
      !canUserAccessTemplate(template, userId, context.roleId)
    ) {
      throw new BadRequestException('Your role cannot submit this form');
    }
    const entityId = actorRole === Roles.DSP ? userId : (dto.entityId ?? null);
    if (template.currentVersion < 1) {
      throw new BadRequestException('Template has no published version');
    }
    let versionRow: FormTemplateVersion | null = null;
    if (dto.templateVersionId) {
      versionRow = await this.versionRepo.findOne({
        where: { id: dto.templateVersionId, templateId: template.id },
      });
      if (!versionRow) {
        throw new BadRequestException(
          'Template version not found for this template',
        );
      }
      if (versionRow.status !== FormTemplateVersionStatus.PUBLISHED) {
        throw new BadRequestException(
          'Submissions are only allowed against published versions',
        );
      }
    } else {
      versionRow = await this.versionRepo.findOne({
        where: {
          templateId: template.id,
          version: template.currentVersion,
          status: FormTemplateVersionStatus.PUBLISHED,
        },
      });
      if (!versionRow) {
        throw new BadRequestException('Current published version not found');
      }
    }
    if (
      userId &&
      (actorRole === Roles.DSP ||
        actorRole === Roles.ADMIN ||
        actorRole === Roles.CARE_COORDINATOR)
    ) {
      const existingSubmission = await this.submissionRepo.findOne({
        where: {
          orgId: submissionOrgId,
          templateId: template.id,
          templateVersionId: versionRow.id,
          submittedById: userId,
          // Care plans are completed once per client, so the same submitter may
          // fill one template version for several clients.
          entityId: entityId ?? IsNull(),
        },
      });
      if (existingSubmission?.status === FormSubmissionStatus.SUBMITTED) {
        throw new BadRequestException(
          'You have already submitted this form version',
        );
      }
      if (
        existingSubmission?.status === FormSubmissionStatus.DRAFT &&
        (dto.status ?? FormSubmissionStatus.SUBMITTED) ===
          FormSubmissionStatus.SUBMITTED
      ) {
        return this.update(
          submissionOrgId,
          existingSubmission.id,
          { data: dto.data, status: FormSubmissionStatus.SUBMITTED },
          files,
          { userId, role: context.role, roleId: context.roleId },
        );
      }
      if (existingSubmission?.status === FormSubmissionStatus.DRAFT) {
        return this.update(
          submissionOrgId,
          existingSubmission.id,
          {
            data: dto.data,
            status: dto.status ?? FormSubmissionStatus.DRAFT,
          },
          files,
          { userId, role: context.role, roleId: context.roleId },
        );
      }
    }
    const status = dto.status ?? FormSubmissionStatus.SUBMITTED;
    const submissionId = randomUUID();
    const filesByField = getFilesByField(files);
    const submittedData: FormSubmissionData = { ...dto.data };
    const fileFieldIds = new Set(
      versionRow.schema.fields
        .filter((field) => field.type === 'file_upload')
        .map((field) => field.id),
    );

    for (const fieldName of filesByField.keys()) {
      if (!fileFieldIds.has(fieldName)) {
        throw new BadRequestException({
          message: 'Form submission validation failed',
          errors: [`Files were uploaded for unknown file field ${fieldName}`],
        });
      }
    }

    if (status === FormSubmissionStatus.SUBMITTED) {
      await this.validateSubmissionData({
        schema: versionRow.schema,
        data: submittedData,
        filesByField,
        orgId: submissionOrgId,
      });
    }

    const normalizedData = await this.normalizeSubmissionFiles({
      orgId: submissionOrgId,
      userId,
      submissionId,
      data: submittedData,
      schema: versionRow.schema,
      files,
    });
    const now = new Date();
    const entity = this.submissionRepo.create({
      id: submissionId,
      orgId: submissionOrgId,
      templateId: template.id,
      templateVersionId: versionRow.id,
      entityType: dto.entityType ?? null,
      entityId,
      data: normalizedData,
      status,
      submittedById: userId,
      submittedAt: status === FormSubmissionStatus.SUBMITTED ? now : null,
    });
    const saved = await this.submissionRepo.save(entity);

    // Emit business event for form/care-plan creation
    const isCarePlan = template.templateType === FormTemplateType.CARE_PLAN;
    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        submissionOrgId,
        isCarePlan ? 'CARE_PLAN' : 'FORM_SUBMISSION',
        isCarePlan ? 'CREATION' : 'SUBMITTED',
        {
          submissionId: saved.id,
          templateId: saved.templateId,
          templateVersionId: saved.templateVersionId,
          templateType: template.templateType,
          entityType: saved.entityType,
          entityId: saved.entityId,
          submittedById: saved.submittedById,
          status: saved.status,
        },
      ),
    );

    return successResponse(saved, 'Form submission created');
  }
}
