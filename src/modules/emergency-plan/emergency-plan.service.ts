import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { successResponse } from '@common/utils';
import { Patient } from '@modules/patient/entities/patient.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import {
  CreateEmergencyPlanDto,
  ListEmergencyPlansQueryDto,
  UpdateEmergencyPlanDto,
} from './dto/emergency-plan.dto';
import {
  EmergencyPlan,
  EmergencyPlanScope,
  EmergencyPlanSourceType,
  EmergencyPlanStatus,
} from './entities/emergency-plan.entity';

/**
 * A plan may be represented as the current approved plan only when it is
 * APPROVED and not deleted. Legacy rows without a status are APPROVED.
 */
export function isCurrentEmergencyPlan(plan: {
  status?: EmergencyPlanStatus | null;
  deletedAt?: Date | null;
}): boolean {
  const status = plan.status ?? EmergencyPlanStatus.APPROVED;
  return status === EmergencyPlanStatus.APPROVED && !plan.deletedAt;
}

@Injectable()
export class EmergencyPlanService {
  constructor(
    @InjectRepository(EmergencyPlan)
    private readonly planRepo: Repository<EmergencyPlan>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(FormSubmission)
    private readonly submissionRepo: Repository<FormSubmission>,
    @InjectRepository(FileRecord)
    private readonly fileRepo: Repository<FileRecord>,
  ) {}

  async findAll(orgId: string, query: ListEmergencyPlansQueryDto = {}) {
    const qb = this.planRepo
      .createQueryBuilder('plan')
      .leftJoinAndSelect('plan.template', 'template')
      .leftJoinAndSelect('plan.formSubmission', 'formSubmission')
      .leftJoinAndSelect('formSubmission.templateVersion', 'templateVersion')
      .leftJoinAndSelect('plan.file', 'file')
      .where('plan.org_id = :orgId', { orgId })
      .andWhere('plan.deleted_at IS NULL')
      .orderBy('plan.created_at', 'DESC');

    if (query.status) {
      qb.andWhere('plan.status = :status', { status: query.status });
    }

    if (query.clientId) {
      qb.andWhere(
        `(plan.scope = :globalScope OR CAST(:clientId AS uuid) = ANY(plan.client_ids))`,
        {
          globalScope: EmergencyPlanScope.GLOBAL,
          clientId: query.clientId,
        },
      );
    }

    const rows = await qb.getMany();
    const withClients = await this.attachClientSummaries(orgId, rows);
    return successResponse(withClients, 'Emergency plans fetched');
  }

  /**
   * FORM-type plans applicable to a client (global + client-assigned).
   * Only APPROVED plans: a changed (SUPERSEDED) or WITHDRAWN plan is never
   * offered as the current plan.
   */
  async findFormPlansForClient(orgId: string, clientId: string | null) {
    const qb = this.planRepo
      .createQueryBuilder('plan')
      .leftJoinAndSelect('plan.template', 'template')
      .leftJoinAndSelect('plan.formSubmission', 'formSubmission')
      .leftJoinAndSelect('formSubmission.templateVersion', 'templateVersion')
      .where('plan.org_id = :orgId', { orgId })
      .andWhere('plan.deleted_at IS NULL')
      .andWhere('plan.status = :approvedStatus', {
        approvedStatus: EmergencyPlanStatus.APPROVED,
      })
      .andWhere('plan.source_type = :formType', {
        formType: EmergencyPlanSourceType.FORM,
      })
      .orderBy('plan.created_at', 'DESC');

    if (clientId) {
      qb.andWhere(
        `(plan.scope = :globalScope OR CAST(:clientId AS uuid) = ANY(plan.client_ids))`,
        {
          globalScope: EmergencyPlanScope.GLOBAL,
          clientId,
        },
      );
    } else {
      qb.andWhere('plan.scope = :globalScope', {
        globalScope: EmergencyPlanScope.GLOBAL,
      });
    }

    return qb.getMany();
  }

  /**
   * Current (APPROVED) plans of any source type that apply to the given
   * clients: org-global plans plus plans assigned to any of `clientIds`.
   * Used by the offline cache snapshot.
   */
  async findCurrentPlansForClients(
    orgId: string,
    clientIds: string[],
  ): Promise<EmergencyPlan[]> {
    const qb = this.planRepo
      .createQueryBuilder('plan')
      .leftJoinAndSelect('plan.template', 'template')
      .leftJoinAndSelect('plan.formSubmission', 'formSubmission')
      .leftJoinAndSelect('formSubmission.templateVersion', 'templateVersion')
      .leftJoinAndSelect('plan.file', 'file')
      .where('plan.org_id = :orgId', { orgId })
      .andWhere('plan.deleted_at IS NULL')
      .andWhere('plan.status = :approvedStatus', {
        approvedStatus: EmergencyPlanStatus.APPROVED,
      })
      .orderBy('plan.created_at', 'DESC');

    if (clientIds.length > 0) {
      qb.andWhere(
        `(plan.scope = :globalScope OR plan.client_ids && CAST(:clientIds AS uuid[]))`,
        { globalScope: EmergencyPlanScope.GLOBAL, clientIds },
      );
    } else {
      qb.andWhere('plan.scope = :globalScope', {
        globalScope: EmergencyPlanScope.GLOBAL,
      });
    }

    return qb.getMany();
  }

  async findOne(id: string, orgId: string) {
    const plan = await this.planRepo.findOne({
      where: { id, orgId, deletedAt: IsNull() },
      relations: [
        'template',
        'formSubmission',
        'formSubmission.templateVersion',
        'file',
      ],
    });
    if (!plan) {
      throw new NotFoundException('Emergency plan not found');
    }
    const [withClients] = await this.attachClientSummaries(orgId, [plan]);
    return successResponse(withClients, 'Emergency plan fetched');
  }

  async create(
    orgId: string,
    actorUserId: string,
    dto: CreateEmergencyPlanDto,
  ) {
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Name is required');
    }

    const clientIds = await this.normalizeClientIds(orgId, dto);
    const { formSubmissionId, templateId, fileId } =
      await this.resolveSourceAssets(orgId, dto);

    const superseded = dto.supersedesPlanId
      ? await this.planRepo.findOne({
          where: { id: dto.supersedesPlanId, orgId, deletedAt: IsNull() },
        })
      : null;
    if (dto.supersedesPlanId && !superseded) {
      throw new NotFoundException('Superseded emergency plan not found');
    }
    if (superseded && superseded.status !== EmergencyPlanStatus.APPROVED) {
      throw new BadRequestException(
        'Only an approved emergency plan can be superseded',
      );
    }

    const saved = await this.planRepo.save(
      this.planRepo.create({
        orgId,
        name,
        scope: dto.scope,
        clientIds,
        sourceType: dto.sourceType,
        templateId,
        formSubmissionId,
        fileId,
        status: EmergencyPlanStatus.APPROVED,
        version: superseded ? (superseded.version ?? 1) + 1 : 1,
        statusChangedAt: new Date(),
        createdBy: actorUserId,
        updatedBy: actorUserId,
      }),
    );

    if (superseded) {
      superseded.status = EmergencyPlanStatus.SUPERSEDED;
      superseded.supersededByPlanId = saved.id;
      superseded.statusChangedAt = new Date();
      superseded.updatedBy = actorUserId;
      await this.planRepo.save(superseded);
    }

    return this.findOne(saved.id, orgId);
  }

  async update(
    id: string,
    orgId: string,
    actorUserId: string,
    dto: UpdateEmergencyPlanDto,
  ) {
    const plan = await this.planRepo.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Emergency plan not found');
    }

    let contentChanged = false;

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) {
        throw new BadRequestException('Name is required');
      }
      contentChanged = contentChanged || name !== plan.name;
      plan.name = name;
    }

    const nextScope = dto.scope ?? plan.scope;
    if (dto.scope !== undefined || dto.clientIds !== undefined) {
      plan.scope = nextScope;
      plan.clientIds = await this.normalizeClientIds(orgId, {
        scope: nextScope,
        clientIds: dto.clientIds ?? plan.clientIds,
      });
      contentChanged = true;
    }

    if (dto.status !== undefined && dto.status !== plan.status) {
      if (plan.status === EmergencyPlanStatus.SUPERSEDED) {
        throw new BadRequestException(
          'A superseded emergency plan cannot be reactivated; use the newer version',
        );
      }
      if (dto.status === EmergencyPlanStatus.SUPERSEDED) {
        throw new BadRequestException(
          'Create a new plan with supersedesPlanId to supersede a plan',
        );
      }
      plan.status = dto.status;
      plan.statusChangedAt = new Date();
      contentChanged = true;
    }

    if (contentChanged) {
      // Version bump lets cached copies detect the plan changed.
      plan.version = (plan.version ?? 1) + 1;
    }

    plan.updatedBy = actorUserId;
    await this.planRepo.save(plan);
    return this.findOne(plan.id, orgId);
  }

  async remove(id: string, orgId: string, actorUserId: string) {
    const plan = await this.planRepo.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Emergency plan not found');
    }
    plan.deletedBy = actorUserId;
    plan.updatedBy = actorUserId;
    await this.planRepo.save(plan);
    await this.planRepo.softRemove(plan);
    return successResponse({ id }, 'Emergency plan deleted');
  }

  /**
   * Attach minimal client display fields for UI (id + name only).
   * Org-scoped; does not expand full patient records.
   * Returns plain objects so `clients` always serializes in JSON.
   */
  private async attachClientSummaries(
    orgId: string,
    plans: EmergencyPlan[],
  ): Promise<
    Array<
      Record<string, unknown> & {
        clients: Array<{
          id: string;
          firstName: string | null;
          lastName: string | null;
        }>;
      }
    >
  > {
    const allIds = Array.from(
      new Set(plans.flatMap((plan) => plan.clientIds ?? [])),
    );
    const byId = new Map<
      string,
      { id: string; firstName: string | null; lastName: string | null }
    >();

    if (allIds.length > 0) {
      const patients = await this.patientRepo.find({
        where: { id: In(allIds), orgId },
        select: ['id', 'firstName', 'lastName'],
      });
      for (const patient of patients) {
        byId.set(patient.id, {
          id: patient.id,
          firstName: patient.firstName,
          lastName: patient.lastName,
        });
      }
    }

    return plans.map((plan) => {
      const plain = {
        id: plan.id,
        orgId: plan.orgId,
        name: plan.name,
        scope: plan.scope,
        clientIds: plan.clientIds ?? [],
        sourceType: plan.sourceType,
        templateId: plan.templateId,
        formSubmissionId: plan.formSubmissionId,
        fileId: plan.fileId,
        status: plan.status ?? EmergencyPlanStatus.APPROVED,
        version: plan.version ?? 1,
        statusChangedAt: plan.statusChangedAt ?? null,
        supersededByPlanId: plan.supersededByPlanId ?? null,
        isCurrent: isCurrentEmergencyPlan(plan),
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
        file: plan.file
          ? {
              id: plan.file.id,
              originalFilename: plan.file.originalFilename,
              mimeType: plan.file.mimeType ?? null,
            }
          : null,
        createdAt: plan.createdAt,
        updatedAt: plan.updatedAt,
        clients: (plan.clientIds ?? []).map(
          (id) =>
            byId.get(id) ?? {
              id,
              firstName: null,
              lastName: null,
            },
        ),
      };
      return plain;
    });
  }

  private async normalizeClientIds(
    orgId: string,
    dto: { scope: EmergencyPlanScope; clientIds?: string[] },
  ): Promise<string[]> {
    if (dto.scope === EmergencyPlanScope.GLOBAL) {
      return [];
    }
    const unique = Array.from(new Set(dto.clientIds ?? []));
    if (unique.length === 0) {
      throw new BadRequestException('Select at least one client');
    }
    const clients = await this.patientRepo.find({
      where: { id: In(unique), orgId },
      select: ['id'],
    });
    if (clients.length !== unique.length) {
      throw new BadRequestException('One or more selected clients are invalid');
    }
    return unique;
  }

  private async resolveSourceAssets(
    orgId: string,
    dto: CreateEmergencyPlanDto,
  ): Promise<{
    formSubmissionId: string | null;
    templateId: string | null;
    fileId: string | null;
  }> {
    if (dto.sourceType === EmergencyPlanSourceType.FORM) {
      if (!dto.formSubmissionId) {
        throw new BadRequestException('Form submission is required');
      }
      const submission = await this.submissionRepo.findOne({
        where: { id: dto.formSubmissionId, orgId },
        relations: ['template'],
      });
      if (!submission) {
        throw new NotFoundException('Form submission not found');
      }
      return {
        formSubmissionId: submission.id,
        templateId: dto.templateId ?? submission.templateId,
        fileId: null,
      };
    }

    if (!dto.fileId) {
      throw new BadRequestException('File is required');
    }
    const file = await this.fileRepo.findOne({
      where: { id: dto.fileId, orgId, deletedAt: IsNull() },
    });
    if (!file) {
      throw new NotFoundException('File not found');
    }
    if (!this.isPdfFileRecord(file)) {
      throw new BadRequestException(
        'Emergency plan document must be a PDF file',
      );
    }
    return {
      formSubmissionId: null,
      templateId: null,
      fileId: file.id,
    };
  }

  /**
   * DOCUMENT source accepts PDF only.
   * Prefer MIME; allow empty MIME + .pdf extension (legacy rows).
   * Reject non-PDF MIME even when the filename ends in .pdf.
   */
  private isPdfFileRecord(file: FileRecord): boolean {
    const mime = (file.mimeType ?? '').trim().toLowerCase();
    const name = (file.originalFilename ?? '').trim().toLowerCase();
    if (mime === 'application/pdf') return true;
    if (!mime && name.endsWith('.pdf')) return true;
    return false;
  }
}
