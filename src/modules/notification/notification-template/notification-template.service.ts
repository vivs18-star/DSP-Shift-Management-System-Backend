import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { successResponse } from '@common/utils';
import { Brackets, In, IsNull, Repository } from 'typeorm';
import { WorkflowStep } from '@modules/workflow/entities/workflow-step.entity';
import {
  CreateNotificationTemplateDto,
  UpdateNotificationTemplateDto,
  UpdateNotificationTemplateStatusDto,
} from './dto/notification-template.dto';
import { NotificationTemplate } from './entities/notification-template.entity';
import { NotificationTemplateAvailability } from './entities/notification-template-availability.entity';
import {
  NotificationTemplateChannel,
  NotificationTemplateContentByChannel,
} from './notification-template.types';
import { UpsertNotificationTemplateAvailabilityDto } from './dto/notification-template-availability.dto';
import { NOTIFICATION_FIELD_CATALOG } from './notification-template.catalog';

const NOTIFICATION_AVAILABILITY_FIELDS_BY_MODULE: Record<
  string,
  Set<string>
> = Object.fromEntries(
  NOTIFICATION_FIELD_CATALOG.map((module) => [
    module.module,
    new Set(module.fields.map((field) => field.field)),
  ]),
);

@Injectable()
export class NotificationTemplateService {
  constructor(
    @InjectRepository(NotificationTemplate)
    private readonly templateRepository: Repository<NotificationTemplate>,
    @InjectRepository(NotificationTemplateAvailability)
    private readonly availabilityRepository: Repository<NotificationTemplateAvailability>,
    @InjectRepository(WorkflowStep)
    private readonly workflowStepRepository: Repository<WorkflowStep>,
  ) {}

  private normalizeChannels(
    channels: NotificationTemplateChannel[] | undefined,
    fallback?: NotificationTemplateChannel,
  ): NotificationTemplateChannel[] {
    const next = (channels ?? []).filter((channel) =>
      Object.values(NotificationTemplateChannel).includes(channel),
    );
    const unique = [...new Set(next)];
    if (unique.length) return unique;
    if (fallback) return [fallback];
    return [NotificationTemplateChannel.IN_APP];
  }

  private normalizeContentByChannel(
    value?: NotificationTemplateContentByChannel,
  ): NotificationTemplateContentByChannel {
    const normalized: NotificationTemplateContentByChannel = {};
    if (!value || typeof value !== 'object') return normalized;

    Object.values(NotificationTemplateChannel).forEach((channel) => {
      const entry = value[channel];
      if (!entry || typeof entry !== 'object') return;
      const body =
        typeof entry.body === 'string' ? entry.body.trim() : undefined;
      const subject =
        typeof entry.subject === 'string'
          ? entry.subject.trim()
          : entry.subject === null
            ? null
            : undefined;

      if (body === undefined) return;

      normalized[channel] =
        channel === NotificationTemplateChannel.EMAIL
          ? { body, subject: subject ?? null }
          : { body };
    });

    return normalized;
  }

  private getLegacyChannelContent(
    channel: NotificationTemplateChannel,
    subject?: string | null,
    body?: string | null,
  ): NotificationTemplateContentByChannel {
    const legacyBody = body?.trim() ?? '';
    if (!legacyBody) return {};
    return {
      [channel]:
        channel === NotificationTemplateChannel.EMAIL
          ? { body: legacyBody, subject: subject?.trim() ?? null }
          : { body: legacyBody },
    };
  }

  private getResolvedContentByChannel(
    template: Pick<
      NotificationTemplate,
      'channels' | 'contentByChannel' | 'channel' | 'subject' | 'body'
    >,
  ): NotificationTemplateContentByChannel {
    const normalized = this.normalizeContentByChannel(
      template.contentByChannel,
    );
    if (Object.keys(normalized).length > 0) return normalized;
    return this.getLegacyChannelContent(
      template.channel ?? NotificationTemplateChannel.IN_APP,
      template.subject,
      template.body,
    );
  }

  private validateChannelsAndContent(
    channels: NotificationTemplateChannel[],
    contentByChannel: NotificationTemplateContentByChannel,
  ) {
    channels.forEach((channel) => {
      const content = contentByChannel[channel];
      if (!content?.body?.trim()) {
        throw new BadRequestException(
          `Body content is required for ${channel} channel`,
        );
      }
      if (
        channel === NotificationTemplateChannel.EMAIL &&
        !content.subject?.trim()
      ) {
        throw new BadRequestException(
          'Subject is required for email templates',
        );
      }
    });
  }

  private resolveTemplateConfiguration(
    dto: CreateNotificationTemplateDto | UpdateNotificationTemplateDto,
    current?: NotificationTemplate,
  ): {
    channels: NotificationTemplateChannel[];
    contentByChannel: NotificationTemplateContentByChannel;
    legacyChannel: NotificationTemplateChannel;
    legacySubject: string | null;
    legacyBody: string;
  } {
    const currentChannels = current
      ? this.normalizeChannels(current.channels, current.channel)
      : [];
    const currentContentByChannel = current
      ? this.getResolvedContentByChannel(current)
      : {};

    let channels = dto.channels
      ? this.normalizeChannels(dto.channels)
      : currentChannels;
    if (!channels.length) {
      channels = this.normalizeChannels(undefined, dto.channel);
    }

    const contentByChannel: NotificationTemplateContentByChannel = {
      ...currentContentByChannel,
      ...this.normalizeContentByChannel(dto.contentByChannel),
    };

    if (
      dto.channel !== undefined ||
      dto.body !== undefined ||
      dto.subject !== undefined
    ) {
      const targetChannel =
        dto.channel ?? channels[0] ?? NotificationTemplateChannel.IN_APP;
      if (!channels.includes(targetChannel)) {
        channels = [targetChannel, ...channels];
      }

      const existing = contentByChannel[targetChannel];
      const legacyFallback =
        current &&
        targetChannel === current.channel &&
        current.body?.trim().length > 0
          ? {
              body: current.body.trim(),
              subject:
                targetChannel === NotificationTemplateChannel.EMAIL
                  ? (current.subject?.trim() ?? null)
                  : undefined,
            }
          : undefined;

      const nextBody =
        dto.body !== undefined
          ? dto.body.trim()
          : (existing?.body ?? legacyFallback?.body ?? '');
      const nextSubject =
        dto.subject !== undefined
          ? (dto.subject?.trim() ?? null)
          : (existing?.subject ?? legacyFallback?.subject ?? null);

      contentByChannel[targetChannel] =
        targetChannel === NotificationTemplateChannel.EMAIL
          ? { body: nextBody, subject: nextSubject }
          : { body: nextBody };
    }

    this.validateChannelsAndContent(channels, contentByChannel);

    const legacyChannel = channels[0] ?? NotificationTemplateChannel.IN_APP;
    const legacyContent = contentByChannel[legacyChannel] ?? { body: '' };

    return {
      channels,
      contentByChannel,
      legacyChannel,
      legacySubject:
        legacyChannel === NotificationTemplateChannel.EMAIL
          ? (legacyContent.subject?.trim() ?? null)
          : null,
      legacyBody: legacyContent.body.trim(),
    };
  }

  private validateAvailabilityScope(module: string, field: string) {
    if (!NOTIFICATION_AVAILABILITY_FIELDS_BY_MODULE[module]?.has(field)) {
      throw new BadRequestException(
        'Module field is not available for notification templates',
      );
    }
  }

  private async hasAvailability(
    templateId: string,
    orgId: string,
    excludeAvailabilityId?: string,
  ) {
    const qb = this.availabilityRepository
      .createQueryBuilder('availability')
      .where('availability.orgId = :orgId', { orgId })
      .andWhere('availability.deletedAt IS NULL')
      .andWhere(':templateId = ANY(availability.templateIds)', { templateId });
    if (excludeAvailabilityId) {
      qb.andWhere('availability.id != :excludeAvailabilityId', {
        excludeAvailabilityId,
      });
    }
    const count = await qb.getCount();
    return count > 0;
  }

  private async validateActiveTemplateHasAvailability(
    templateId: string,
    orgId: string,
  ) {
    if (!(await this.hasAvailability(templateId, orgId))) {
      throw new BadRequestException(
        'Assign at least one module field before activating this template',
      );
    }
  }

  private async validateTemplateIds(templateIds: string[], orgId: string) {
    if (templateIds.length === 0) return;
    const templates = await this.templateRepository.find({
      where: { id: In(templateIds), orgId, deletedAt: IsNull() },
    });
    if (templates.length !== templateIds.length) {
      throw new BadRequestException(
        'One or more notification templates are invalid',
      );
    }
  }

  async findAll(
    orgId: string,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
      };
      channel?: NotificationTemplateChannel;
      isActive?: string;
    },
  ) {
    const {
      options: {
        page = 1,
        limit = 10,
        search = '',
        sortColumn = 'createdAt',
        sortOrder = 'DESC',
      } = {},
      channel,
      isActive,
    } = params;
    const skip = (Number(page) - 1) * Number(limit);
    const qb = this.templateRepository
      .createQueryBuilder('template')
      .where('template.orgId = :orgId', { orgId })
      .andWhere('template.deletedAt IS NULL');

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('template.name ILIKE :search', { search: `%${search}%` })
            .orWhere('template.subject ILIKE :search', {
              search: `%${search}%`,
            });
        }),
      );
    }

    if (
      channel &&
      Object.values(NotificationTemplateChannel).includes(channel)
    ) {
      qb.andWhere(
        '(template.channel = :channel OR :channel = ANY(template.channels))',
        { channel },
      );
    }

    if (isActive === 'true' || isActive === 'false') {
      qb.andWhere('template.isActive = :isActive', {
        isActive: isActive === 'true',
      });
    }

    const validSortColumns: Record<string, string> = {
      name: 'template.name',
      channel: 'template.channel',
      subject: 'template.subject',
      isActive: 'template.isActive',
      createdAt: 'template.createdAt',
      updatedAt: 'template.updatedAt',
    };
    qb.orderBy(
      validSortColumns[sortColumn] ?? 'template.createdAt',
      String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
    );

    const total = await qb.getCount();
    const rows = await qb.skip(skip).take(Number(limit)).getMany();
    return successResponse(
      {
        rows,
        total,
        page: Number(page),
        limit: Number(limit),
        hasMore: skip + rows.length < total,
      },
      'Notification templates fetched successfully',
    );
  }

  async findOne(id: string, orgId: string) {
    const template = await this.templateRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!template)
      throw new NotFoundException('Notification template not found');
    return successResponse(
      template,
      'Notification template fetched successfully',
    );
  }

  async create(dto: CreateNotificationTemplateDto, user: AuthTokenPayload) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    const configuration = this.resolveTemplateConfiguration(dto);
    if (dto.isActive) {
      throw new BadRequestException(
        'Assign at least one module field before activating this template',
      );
    }
    const template = this.templateRepository.create({
      name: dto.name.trim(),
      orgId: user.org_id,
      channel: configuration.legacyChannel,
      channels: configuration.channels,
      subject: configuration.legacySubject,
      body: configuration.legacyBody,
      contentByChannel: configuration.contentByChannel,
      isActive: false,
      createdBy: user.id ?? null,
      updatedBy: user.id ?? null,
    });
    const saved = await this.templateRepository.save(template);
    return successResponse(saved, 'Notification template created successfully');
  }

  async update(
    id: string,
    dto: UpdateNotificationTemplateDto,
    user: AuthTokenPayload,
  ) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    const template = await this.templateRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: IsNull() },
    });
    if (!template)
      throw new NotFoundException('Notification template not found');
    const configuration = this.resolveTemplateConfiguration(dto, template);
    const nextIsActive = dto.isActive ?? template.isActive;
    if (nextIsActive) {
      await this.validateActiveTemplateHasAvailability(id, user.org_id);
    }
    if (dto.name !== undefined) template.name = dto.name.trim();
    if (dto.isActive !== undefined) template.isActive = dto.isActive;
    template.channel = configuration.legacyChannel;
    template.channels = configuration.channels;
    template.subject = configuration.legacySubject;
    template.body = configuration.legacyBody;
    template.contentByChannel = configuration.contentByChannel;
    template.updatedBy = user.id ?? null;
    const saved = await this.templateRepository.save(template);
    return successResponse(saved, 'Notification template updated successfully');
  }

  async updateStatus(
    id: string,
    dto: UpdateNotificationTemplateStatusDto,
    user: AuthTokenPayload,
  ) {
    return this.update(id, { isActive: dto.isActive }, user);
  }

  async remove(id: string, user: AuthTokenPayload) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    const template = await this.templateRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: IsNull() },
    });
    if (!template)
      throw new NotFoundException('Notification template not found');
    const activeWorkflowUsageCount = await this.workflowStepRepository
      .createQueryBuilder('step')
      .innerJoin('step.workflow', 'workflow')
      .where('workflow.orgId = :orgId', { orgId: user.org_id })
      .andWhere('workflow.deletedAt IS NULL')
      .andWhere('workflow.status = :status', { status: 'ACTIVE' })
      .andWhere(
        "(step.properties ->> 'templateId' = :templateId OR (jsonb_typeof(step.properties -> 'tagOverrides') = 'array' AND step.properties -> 'tagOverrides' @> CAST(:overrideMatch AS jsonb)))",
        {
          templateId: id,
          overrideMatch: JSON.stringify([{ templateId: id }]),
        },
      )
      .getCount();
    if (activeWorkflowUsageCount > 0) {
      throw new BadRequestException(
        'Template is used by active workflows and cannot be deleted',
      );
    }
    const availabilityRows = await this.availabilityRepository.find({
      where: { orgId: user.org_id, deletedAt: IsNull() },
    });
    const rowsToUpdate: NotificationTemplateAvailability[] = [];
    const rowsToDelete: NotificationTemplateAvailability[] = [];
    for (const row of availabilityRows) {
      if (row.templateIds.includes(id)) {
        const remainingTemplateIds = row.templateIds.filter(
          (templateId) => templateId !== id,
        );
        row.updatedBy = user.id ?? null;
        if (remainingTemplateIds.length === 0) {
          rowsToDelete.push(row);
        } else {
          row.templateIds = remainingTemplateIds;
          rowsToUpdate.push(row);
        }
      }
    }
    if (rowsToUpdate.length > 0) {
      await this.availabilityRepository.save(rowsToUpdate);
    }
    if (rowsToDelete.length > 0) {
      await this.availabilityRepository.softRemove(rowsToDelete);
    }
    await this.templateRepository.softRemove(template);
    return successResponse(
      { id },
      'Notification template deleted successfully',
    );
  }

  getCatalog() {
    return successResponse(
      NOTIFICATION_FIELD_CATALOG,
      'Notification field catalog fetched successfully',
    );
  }

  /**
   * Active templates the workflow builder may offer for a module (and
   * optionally a single field), grouped by field, with each template's channels.
   */
  async findBuilderOptions(
    orgId: string,
    params: { module?: string; field?: string },
  ) {
    const module = params.module?.trim();
    const field = params.field?.trim();
    if (!module || !NOTIFICATION_AVAILABILITY_FIELDS_BY_MODULE[module]) {
      throw new BadRequestException('A valid module is required');
    }
    if (field) this.validateAvailabilityScope(module, field);

    const rows = await this.availabilityRepository.find({
      where: {
        orgId,
        module,
        ...(field ? { field } : {}),
        deletedAt: IsNull(),
      },
      order: { section: 'ASC', field: 'ASC' },
    });
    const templateIds = [...new Set(rows.flatMap((row) => row.templateIds))];
    const templates = templateIds.length
      ? await this.templateRepository.find({
          where: {
            id: In(templateIds),
            orgId,
            isActive: true,
            deletedAt: IsNull(),
          },
          order: { name: 'ASC' },
        })
      : [];
    const templateById = new Map(
      templates.map((template) => [
        template.id,
        {
          id: template.id,
          name: template.name,
          channels: this.normalizeChannels(template.channels, template.channel),
        },
      ]),
    );

    const fields = rows.map((row) => ({
      module: row.module,
      section: row.section,
      field: row.field,
      templates: row.templateIds
        .map((templateId) => templateById.get(templateId))
        .filter(
          (template): template is NonNullable<typeof template> => !!template,
        ),
    }));

    return successResponse(
      {
        module,
        fields,
        templates: [...templateById.values()],
      },
      'Notification builder options fetched successfully',
    );
  }

  async findAvailability(orgId: string) {
    const rows = await this.availabilityRepository.find({
      where: { orgId, deletedAt: IsNull() },
      order: { module: 'ASC', section: 'ASC', field: 'ASC' },
    });
    return successResponse(
      rows,
      'Notification availability fetched successfully',
    );
  }

  async upsertAvailability(
    dto: UpsertNotificationTemplateAvailabilityDto,
    user: AuthTokenPayload,
  ) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    this.validateAvailabilityScope(dto.module, dto.field);
    await this.validateTemplateIds(dto.templateIds, user.org_id);
    let row = await this.availabilityRepository.findOne({
      where: {
        orgId: user.org_id,
        module: dto.module,
        section: dto.section,
        field: dto.field,
        deletedAt: IsNull(),
      },
    });
    const currentTemplateIds = row?.templateIds ?? [];
    const removedTemplateIds = currentTemplateIds.filter(
      (templateId) => !dto.templateIds.includes(templateId),
    );
    if (removedTemplateIds.length > 0) {
      const removedActiveTemplates = await this.templateRepository.find({
        where: {
          id: In(removedTemplateIds),
          orgId: user.org_id,
          isActive: true,
          deletedAt: IsNull(),
        },
      });
      for (const template of removedActiveTemplates) {
        const hasOtherAvailability = await this.hasAvailability(
          template.id,
          user.org_id,
          row?.id,
        );
        if (!hasOtherAvailability) {
          throw new BadRequestException(
            'Deactivate this template before removing its last module field',
          );
        }
      }
    }
    if (dto.templateIds.length === 0) {
      if (row) {
        const softRemoved = await this.availabilityRepository.softRemove(row);
        return successResponse(
          softRemoved,
          'Notification availability saved successfully',
        );
      }
      return successResponse(
        null,
        'Notification availability saved successfully',
      );
    }
    if (!row) {
      row = this.availabilityRepository.create({
        orgId: user.org_id,
        module: dto.module,
        section: dto.section,
        field: dto.field,
        createdBy: user.id ?? null,
      });
    }
    row.templateIds = dto.templateIds;
    row.updatedBy = user.id ?? null;
    const saved = await this.availabilityRepository.save(row);
    return successResponse(
      saved,
      'Notification availability saved successfully',
    );
  }
}
