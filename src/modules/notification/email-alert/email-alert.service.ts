import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { successResponse } from '@common/utils';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { UserStatus } from '@common/constants';
import { MailService } from '@shared/mail/mail.service';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { TagAssignment } from '@modules/tags/entities/tag-assignment.entity';
import { TagSubjectType } from '@modules/tags/entities/tag-subject-type.enum';
import { Tag } from '@modules/tags/entities/tag.entity';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import {
  CreateEmailAlertDto,
  UpdateEmailAlertDto,
  UpdateEmailAlertStatusDto,
  UpdateHardCodedEmailAlertDto,
} from './dto/email-alert.dto';
import { EmailAlertConfig } from './entities/email-alert-config.entity';
import { EmailAlertDeliveryLog } from './entities/email-alert-delivery-log.entity';
import { EmailAlertHardCodedConfig } from './entities/email-alert-hard-coded-config.entity';
import { EmailAlertHardCodedDeliveryLog } from './entities/email-alert-hard-coded-delivery-log.entity';
import {
  HARD_CODED_EMAIL_ALERTS,
  HardCodedEmailAlertKey,
  collectInvalidHardCodedPlaceholders,
  isHardCodedEmailAlertKey,
  resolveHardCodedTemplateText,
} from './hard-coded-email-alert.registry';
import {
  EmailAlertDeliveryStatus,
  EmailAlertFrequencyConfig,
  EmailAlertFrequencyType,
} from './email-alert.types';
import {
  EMAIL_ALERT_DEFAULT_TIME_ZONE,
  isScheduledAlertDue,
  isWithinRecurringSendWindow,
  localClock,
} from './email-alert-window.util';
import moment from 'moment-timezone';

type ResolvedEmailRecipient = {
  userId: string;
  email: string;
  name: string;
};

type HardCodedAlertSendOptions = {
  triggerBatchId?: string;
  sourceType?: string;
  sourceId?: string;
  recipientUserIds?: string[];
};

const EVENING_START_MINUTES = 18 * 60;
const ALLOWED_BODY_PLACEHOLDERS = new Set([
  'name',
  'email',
  'alertName',
  'clientName',
  'availableHours',
  'threshold',
]);

/** Only filled when a client drops at or below low_hours_threshold (not on scheduled sends). */
const LOW_HOURS_ONLY_PLACEHOLDERS = new Set([
  'clientName',
  'availableHours',
  'threshold',
]);

const DEFAULT_FREQUENCY_CONFIG: EmailAlertFrequencyConfig = {
  frequencyConfigured: false,
  startTime: '09:00',
  endTime: '17:00',
  daysOfWeek: [1, 2, 3, 4, 5],
  intervalMinutes: 60,
  randomize: false,
  quietHours: { enabled: false },
  preventDuplicates: true,
  timeOfDay: '09:00',
  repeatType: 'daily',
  monthlyDays: [],
  monthlyLastDay: false,
};

@Injectable()
export class EmailAlertService {
  constructor(
    @InjectRepository(EmailAlertConfig)
    private readonly emailAlertRepository: Repository<EmailAlertConfig>,
    @InjectRepository(EmailAlertHardCodedConfig)
    private readonly hardCodedConfigRepository: Repository<EmailAlertHardCodedConfig>,
    @InjectRepository(EmailAlertHardCodedDeliveryLog)
    private readonly hardCodedDeliveryLogRepository: Repository<EmailAlertHardCodedDeliveryLog>,
    @InjectRepository(EmailAlertDeliveryLog)
    private readonly deliveryLogRepository: Repository<EmailAlertDeliveryLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    @InjectRepository(TagAssignment)
    private readonly tagAssignmentRepository: Repository<TagAssignment>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    private readonly mailService: MailService,
    private readonly dataSource: DataSource,
  ) {}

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
      isActive,
    } = params;
    const skip = (Number(page) - 1) * Number(limit);
    const qb = this.emailAlertRepository
      .createQueryBuilder('alert')
      .where('alert.orgId = :orgId', { orgId })
      .andWhere('alert.deletedAt IS NULL');

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('alert.name ILIKE :search', { search: `%${search}%` })
            .orWhere('alert.subject ILIKE :search', {
              search: `%${search}%`,
            });
        }),
      );
    }

    if (isActive === 'true' || isActive === 'false') {
      qb.andWhere('alert.isActive = :isActive', {
        isActive: isActive === 'true',
      });
    }

    const validSortColumns: Record<string, string> = {
      name: 'alert.name',
      isActive: 'alert.isActive',
      frequencyType: 'alert.frequencyType',
      createdAt: 'alert.createdAt',
      updatedAt: 'alert.updatedAt',
    };
    qb.orderBy(
      validSortColumns[sortColumn] ?? 'alert.createdAt',
      String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
    );

    const [rows, total] = await qb
      .skip(skip)
      .take(Number(limit))
      .getManyAndCount();
    return successResponse(
      {
        rows,
        total,
        page: Number(page),
        limit: Number(limit),
        hasMore: skip + rows.length < total,
      },
      'Email alerts fetched successfully',
    );
  }

  async findDeliveryLogs(
    configId: string,
    orgId: string,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
      };
      status?: string;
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
      status,
    } = params;
    const skip = (Number(page) - 1) * Number(limit);

    // Verify email alert config exists and belongs to this organization
    const config = await this.emailAlertRepository.findOne({
      where: { id: configId, orgId, deletedAt: IsNull() },
    });
    if (!config) {
      throw new NotFoundException('Email alert config not found');
    }

    const qb = this.deliveryLogRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.user', 'user')
      .where('log.emailAlertConfigId = :configId', { configId })
      .andWhere('log.orgId = :orgId', { orgId });

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('log.email ILIKE :search', { search: `%${search}%` })
            .orWhere('user.firstName ILIKE :search', { search: `%${search}%` })
            .orWhere('user.lastName ILIKE :search', { search: `%${search}%` });
        }),
      );
    }

    if (status && status !== 'all') {
      qb.andWhere('log.status = :status', { status });
    }

    const validSortColumns: Record<string, string> = {
      email: 'log.email',
      status: 'log.status',
      scheduledFor: 'log.scheduledFor',
      sentAt: 'log.sentAt',
      createdAt: 'log.createdAt',
    };
    qb.orderBy(
      validSortColumns[sortColumn] ?? 'log.createdAt',
      String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
    );

    const total = await qb.getCount();
    const data = await qb.skip(skip).take(Number(limit)).getMany();

    return successResponse(
      {
        data,
        total,
        page: Number(page),
        limit: Number(limit),
        hasMore: skip + data.length < total,
      },
      'Delivery logs fetched successfully',
    );
  }

  async findOne(id: string, orgId: string) {
    const alert = await this.emailAlertRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!alert) throw new NotFoundException('Email alert not found');
    return successResponse(alert, 'Email alert fetched successfully');
  }

  private async updateInformationLeavingOrgFlag(
    alert: EmailAlertConfig,
  ): Promise<void> {
    const recipients = await this.resolveRecipients(alert);
    alert.informationLeavingOrg = recipients.some(
      (r) => r.email && !r.email.toLowerCase().endsWith('@rgoregon.com'),
    );
  }

  async create(dto: CreateEmailAlertDto, user: AuthTokenPayload) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    this.assertAllowedPlaceholders(dto.body);
    this.assertAllowedPlaceholders(dto.subject);
    this.assertLowHoursPlaceholdersConfig(
      `${dto.subject}\n${dto.body}`,
      dto.lowHoursThreshold,
    );
    await this.assertRecipientsAllowed(user.org_id, dto);
    const frequencyType =
      dto.frequencyType ?? EmailAlertFrequencyType.RECURRING;
    const frequencyConfig = this.mergeFrequencyConfig(dto.frequencyConfig);
    const isActive = dto.isActive ?? false;
    this.assertCanActivate(isActive, frequencyConfig);
    if (isActive || this.hasFrequencyConfigured(frequencyConfig)) {
      this.assertFrequencyConfigValid(frequencyType, frequencyConfig);
    }
    const alert = this.emailAlertRepository.create({
      ...dto,
      orgId: user.org_id,
      templateId: dto.templateId ?? null,
      manualUserIds: dto.manualUserIds ?? [],
      manualRoleIds: dto.manualRoleIds ?? [],
      manualTagIds: dto.manualTagIds ?? [],
      isActive,
      frequencyType,
      frequencyConfig,
      createdBy: user.id ?? null,
      updatedBy: user.id ?? null,
    });
    await this.updateInformationLeavingOrgFlag(alert);
    const saved = await this.emailAlertRepository.save(alert);
    return successResponse(saved, 'Email alert created successfully');
  }

  async update(id: string, dto: UpdateEmailAlertDto, user: AuthTokenPayload) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    const alert = await this.emailAlertRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: IsNull() },
    });
    if (!alert) throw new NotFoundException('Email alert not found');
    if (dto.body !== undefined) this.assertAllowedPlaceholders(dto.body);
    if (dto.subject !== undefined) this.assertAllowedPlaceholders(dto.subject);
    this.assertLowHoursPlaceholdersConfig(
      `${dto.subject ?? alert.subject}\n${dto.body ?? alert.body}`,
      dto.lowHoursThreshold ?? alert.lowHoursThreshold,
    );
    await this.assertRecipientsAllowed(user.org_id, dto);
    let frequencyConfig = alert.frequencyConfig ?? {};
    const frequencyType = dto.frequencyType ?? alert.frequencyType;
    const isActive = dto.isActive ?? alert.isActive;
    if (dto.frequencyType || dto.frequencyConfig) {
      frequencyConfig = this.mergeFrequencyConfig({
        ...(alert.frequencyConfig ?? {}),
        ...(dto.frequencyConfig ?? {}),
      });
      frequencyConfig.randomizeNextRunAt = undefined;
    }
    this.assertCanActivate(isActive, frequencyConfig);
    if (isActive || this.hasFrequencyConfigured(frequencyConfig)) {
      this.assertFrequencyConfigValid(frequencyType, frequencyConfig);
    }
    Object.assign(alert, dto, {
      isActive,
      frequencyType,
      frequencyConfig,
      updatedBy: user.id ?? null,
    });
    await this.updateInformationLeavingOrgFlag(alert);
    const saved = await this.emailAlertRepository.save(alert);
    return successResponse(saved, 'Email alert updated successfully');
  }

  async updateStatus(
    id: string,
    dto: UpdateEmailAlertStatusDto,
    user: AuthTokenPayload,
  ) {
    return this.update(id, { isActive: dto.isActive }, user);
  }

  async remove(id: string, user: AuthTokenPayload) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    const alert = await this.emailAlertRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: IsNull() },
    });
    if (!alert) throw new NotFoundException('Email alert not found');
    await this.emailAlertRepository.softRemove(alert);
    return successResponse({ id }, 'Email alert deleted successfully');
  }

  async getRecipientOptions(orgId: string) {
    const [users, roles, tags, assignments] = await Promise.all([
      this.getOrgUsers(orgId),
      this.roleRepository.find({ order: { name: 'ASC' } }),
      this.tagRepository.find({
        where: { orgId, isActive: true, deletedAt: IsNull() },
        order: { label: 'ASC' },
      }),
      this.tagAssignmentRepository.find({
        where: { orgId, deletedAt: IsNull() },
      }),
    ]);
    return successResponse(
      {
        users: users.map((user) => ({
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          role: user.role,
        })),
        roles,
        tags,
        tagAssignments: assignments.map((a) => ({
          tagId: a.tagId,
          subjectType: a.subjectType,
          subjectId: a.subjectId,
          expiresAt: a.expiresAt,
        })),
      },
      'Email alert recipient options fetched successfully',
    );
  }

  async findAllHardCoded(orgId: string) {
    const configs = await this.hardCodedConfigRepository.find({
      where: { orgId },
    });
    const configByKey = new Map(
      configs.map((config) => [config.alertKey, config]),
    );

    const rows = Object.values(HARD_CODED_EMAIL_ALERTS).map((definition) => {
      const config = configByKey.get(definition.key);
      return {
        key: definition.key,
        name: definition.name,
        subject: resolveHardCodedTemplateText(
          config?.subject,
          definition.subject,
        ),
        body: resolveHardCodedTemplateText(config?.body, definition.body),
        manualUserIds: config?.manualUserIds ?? [],
        isActive: config?.isActive ?? false,
        updatedAt: config?.updatedAt ?? null,
      };
    });

    return successResponse(
      rows,
      'Hard-coded email alerts fetched successfully',
    );
  }

  async updateHardCoded(
    alertKey: string,
    dto: UpdateHardCodedEmailAlertDto,
    user: AuthTokenPayload,
  ) {
    if (!user.org_id) throw new BadRequestException('Organization is required');
    if (!isHardCodedEmailAlertKey(alertKey)) {
      throw new NotFoundException('Hard-coded email alert not found');
    }

    const definition = HARD_CODED_EMAIL_ALERTS[alertKey];
    let config = await this.hardCodedConfigRepository.findOne({
      where: { orgId: user.org_id, alertKey },
    });

    const manualUserIds = dto.manualUserIds ?? config?.manualUserIds ?? [];
    const isActive = dto.isActive ?? config?.isActive ?? false;
    const subject =
      dto.subject !== undefined
        ? dto.subject.trim()
        : resolveHardCodedTemplateText(config?.subject, definition.subject);
    const body =
      dto.body !== undefined
        ? dto.body.trim()
        : resolveHardCodedTemplateText(config?.body, definition.body);

    if (!subject || !body) {
      throw new BadRequestException('Subject and body are required');
    }

    const invalidPlaceholders = collectInvalidHardCodedPlaceholders(
      alertKey,
      subject,
      body,
    );
    if (invalidPlaceholders.length) {
      throw new BadRequestException(
        `Unsupported placeholders: ${invalidPlaceholders.join(', ')}`,
      );
    }

    await this.assertRecipientsAllowed(user.org_id, { manualUserIds });

    if (isActive && manualUserIds.length === 0) {
      throw new BadRequestException(
        'Select at least one user before activating this alert',
      );
    }

    if (!config) {
      config = this.hardCodedConfigRepository.create({
        orgId: user.org_id,
        alertKey,
        manualUserIds,
        isActive,
        subject: dto.subject !== undefined ? subject : null,
        body: dto.body !== undefined ? body : null,
      });
    } else {
      config.manualUserIds = manualUserIds;
      config.isActive = isActive;
      if (dto.subject !== undefined) {
        config.subject = subject;
      }
      if (dto.body !== undefined) {
        config.body = body;
      }
    }

    const saved = await this.hardCodedConfigRepository.save(config);

    return successResponse(
      {
        key: definition.key,
        name: definition.name,
        subject: resolveHardCodedTemplateText(
          saved.subject,
          definition.subject,
        ),
        body: resolveHardCodedTemplateText(saved.body, definition.body),
        manualUserIds: saved.manualUserIds,
        isActive: saved.isActive,
        updatedAt: saved.updatedAt,
      },
      'Hard-coded email alert updated successfully',
    );
  }

  async findHardCodedDeliveryLogs(
    orgId: string,
    alertKey: string,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
      };
      status?: string;
    },
  ) {
    if (!isHardCodedEmailAlertKey(alertKey)) {
      throw new NotFoundException('Hard-coded email alert not found');
    }

    const {
      options: {
        page = 1,
        limit = 10,
        search = '',
        sortColumn = 'createdAt',
        sortOrder = 'DESC',
      } = {},
      status,
    } = params;
    const skip = (Number(page) - 1) * Number(limit);

    const qb = this.hardCodedDeliveryLogRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.user', 'user')
      .where('log.orgId = :orgId', { orgId })
      .andWhere('log.alertKey = :alertKey', { alertKey });

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('log.email ILIKE :search', { search: `%${search}%` })
            .orWhere('user.firstName ILIKE :search', { search: `%${search}%` })
            .orWhere('user.lastName ILIKE :search', { search: `%${search}%` });
        }),
      );
    }

    if (status && status !== 'all') {
      qb.andWhere('log.status = :status', { status });
    }

    const validSortColumns: Record<string, string> = {
      email: 'log.email',
      status: 'log.status',
      sentAt: 'log.sentAt',
      createdAt: 'log.createdAt',
    };
    qb.orderBy(
      validSortColumns[sortColumn] ?? 'log.createdAt',
      String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
    );

    const total = await qb.getCount();
    const data = await qb.skip(skip).take(Number(limit)).getMany();

    return successResponse(
      {
        data,
        total,
        page: Number(page),
        limit: Number(limit),
      },
      'Hard-coded email alert delivery logs fetched successfully',
    );
  }

  async resendHardCodedDeliveryLog(
    orgId: string,
    alertKey: string,
    logId: string,
  ) {
    if (!isHardCodedEmailAlertKey(alertKey)) {
      throw new NotFoundException('Hard-coded email alert not found');
    }

    const log = await this.hardCodedDeliveryLogRepository.findOne({
      where: { id: logId, orgId, alertKey },
    });
    if (!log) {
      throw new NotFoundException('Delivery log not found');
    }

    await this.sendHardCodedAlert(orgId, alertKey, log.context ?? {}, {
      triggerBatchId: randomUUID(),
      sourceType: log.sourceType ?? undefined,
      sourceId: log.sourceId ?? undefined,
      recipientUserIds: log.userId ? [log.userId] : undefined,
    });

    return successResponse(
      { id: logId },
      'Hard-coded email alert resent successfully',
    );
  }

  async resendHardCodedTriggerBatch(
    orgId: string,
    alertKey: string,
    triggerBatchId: string,
  ) {
    if (!isHardCodedEmailAlertKey(alertKey)) {
      throw new NotFoundException('Hard-coded email alert not found');
    }

    const sample = await this.hardCodedDeliveryLogRepository.findOne({
      where: { orgId, alertKey, triggerBatchId },
      order: { createdAt: 'ASC' },
    });
    if (!sample) {
      throw new NotFoundException('Delivery batch not found');
    }

    const config = await this.hardCodedConfigRepository.findOne({
      where: { orgId, alertKey, isActive: true },
    });
    if (!config?.manualUserIds?.length) {
      throw new BadRequestException(
        'Activate this alert and assign at least one recipient before resending.',
      );
    }

    await this.sendHardCodedAlert(orgId, alertKey, sample.context ?? {}, {
      triggerBatchId: randomUUID(),
      sourceType: sample.sourceType ?? undefined,
      sourceId: sample.sourceId ?? undefined,
    });

    return successResponse(
      { triggerBatchId },
      'Hard-coded email alert resent to all assigned recipients',
    );
  }

  async checkAndTriggerLowHoursAlert(patientId: string): Promise<void> {
    const patient = await this.patientRepository.findOne({
      where: { id: patientId },
    });
    if (!patient || patient.availableHours == null) return;

    const availableHours = Number(patient.availableHours);
    if (Number.isNaN(availableHours)) return;

    const clientName =
      `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || 'Client';

    const alerts = await this.emailAlertRepository.find({
      where: {
        orgId: patient.orgId,
        isActive: true,
        deletedAt: IsNull(),
      },
    });

    const matchingAlerts = alerts.filter((alert) => {
      if (alert.lowHoursThreshold == null) return false;
      return availableHours <= Number(alert.lowHoursThreshold);
    });

    const monthKey = moment
      .tz(new Date(), EMAIL_ALERT_DEFAULT_TIME_ZONE)
      .format('YYYY-MM');
    for (const alert of matchingAlerts) {
      // MED-BUG-05: one send per alert, client, threshold and month. Every
      // later clock-out in the month used to send the same email again.
      const claimed = await this.claimLowHoursSend(
        alert,
        patient.id,
        monthKey,
      );
      if (!claimed) continue;
      await this.sendLowHoursAlert(alert, {
        clientName,
        availableHours: String(availableHours),
        threshold: String(alert.lowHoursThreshold),
      });
    }
  }

  /**
   * Records the low-hours send for this alert, client, threshold and month.
   * Returns false when it was already sent: the unique key makes the claim
   * atomic, so two concurrent clock-outs cannot both send.
   */
  private async claimLowHoursSend(
    alert: EmailAlertConfig,
    patientId: string,
    monthKey: string,
  ): Promise<boolean> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `INSERT INTO "email_alert_low_hours_sends"
         ("email_alert_config_id", "patient_id", "month_key", "threshold")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("email_alert_config_id", "patient_id", "month_key", "threshold")
       DO NOTHING
       RETURNING "id"`,
      [alert.id, patientId, monthKey, String(Number(alert.lowHoursThreshold))],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  private async sendLowHoursAlert(
    alert: EmailAlertConfig,
    context: Record<string, string>,
  ): Promise<void> {
    const recipients = await this.resolveRecipients(alert);
    if (!recipients.length) return;

    for (const recipient of recipients) {
      const log = await this.deliveryLogRepository.save(
        this.deliveryLogRepository.create({
          emailAlertConfigId: alert.id,
          orgId: alert.orgId,
          userId: recipient.userId,
          email: recipient.email,
          status: EmailAlertDeliveryStatus.PENDING,
          scheduledFor: new Date(),
        }),
      );
      try {
        await this.mailService.sendRawMail({
          to: recipient.email,
          subject: this.renderBody(alert.subject, recipient, alert, context),
          html: this.renderBody(alert.body, recipient, alert, context),
        });
        log.status = EmailAlertDeliveryStatus.SENT;
        log.sentAt = new Date();
        log.errorMessage = null;
      } catch (error) {
        log.status = EmailAlertDeliveryStatus.FAILED;
        log.errorMessage =
          error instanceof Error ? error.message : 'Unknown email send error';
      }
      await this.deliveryLogRepository.save(log);
    }
  }

  async resolveRecipients(
    alert: EmailAlertConfig,
  ): Promise<ResolvedEmailRecipient[]> {
    const usersById = new Map<string, User>();
    const manualUsers = await this.getUsersByIdsInOrg(
      alert.orgId,
      alert.manualUserIds ?? [],
    );
    manualUsers.forEach((user) => usersById.set(user.id, user));

    const roleUsers = await this.getUsersByRoleIdsInOrg(
      alert.orgId,
      alert.manualRoleIds ?? [],
    );
    roleUsers.forEach((user) => usersById.set(user.id, user));

    const tagUsers = await this.getUsersByTagIdsInOrg(
      alert.orgId,
      alert.manualTagIds ?? [],
    );
    tagUsers.forEach((user) => usersById.set(user.id, user));

    return [...usersById.values()]
      .filter((user) => Boolean(user.email))
      .map((user) => ({
        userId: user.id,
        email: user.email,
        name: `${user.firstName} ${user.lastName}`.trim(),
      }));
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async executeDueAlertsCron() {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.DUE_EMAIL_ALERTS,
      () => this.executeDueAlerts(),
    );
  }

  async executeDueAlerts() {
    const alerts = await this.emailAlertRepository.find({
      where: { isActive: true, deletedAt: IsNull() },
    });
    for (const alert of alerts) {
      // Low-hours alerts fire only after a shift deduction (checkAndTriggerLowHoursAlert).
      if (alert.lowHoursThreshold != null) continue;
      if (!this.shouldExecute(alert)) continue;
      await this.executeAlert(alert);
    }
  }

  private async executeAlert(alert: EmailAlertConfig) {
    const recipients = await this.resolveRecipients(alert);
    if (!recipients.length) {
      await this.deliveryLogRepository.save(
        this.deliveryLogRepository.create({
          emailAlertConfigId: alert.id,
          orgId: alert.orgId,
          userId: null,
          email: 'no-recipient',
          status: EmailAlertDeliveryStatus.SKIPPED,
          errorMessage: 'No whitelisted recipients resolved',
          scheduledFor: new Date(),
        }),
      );
      alert.lastExecutedAt = new Date();
      this.scheduleNextRandomRun(alert);
      await this.emailAlertRepository.save(alert);
      return;
    }

    for (const recipient of recipients) {
      const log = await this.deliveryLogRepository.save(
        this.deliveryLogRepository.create({
          emailAlertConfigId: alert.id,
          orgId: alert.orgId,
          userId: recipient.userId,
          email: recipient.email,
          status: EmailAlertDeliveryStatus.PENDING,
          scheduledFor: new Date(),
        }),
      );
      try {
        await this.mailService.sendRawMail({
          to: recipient.email,
          subject: this.renderBody(alert.subject, recipient, alert, {}),
          html: this.renderBody(alert.body, recipient, alert, {}),
        });
        log.status = EmailAlertDeliveryStatus.SENT;
        log.sentAt = new Date();
        log.errorMessage = null;
      } catch (error) {
        log.status = EmailAlertDeliveryStatus.FAILED;
        log.errorMessage =
          error instanceof Error ? error.message : 'Unknown email send error';
      }
      await this.deliveryLogRepository.save(log);
    }

    alert.lastExecutedAt = new Date();
    this.scheduleNextRandomRun(alert);
    await this.emailAlertRepository.save(alert);
  }

  private shouldExecute(alert: EmailAlertConfig): boolean {
    const config = alert.frequencyConfig ?? {};
    return alert.frequencyType === EmailAlertFrequencyType.SCHEDULED
      ? this.shouldExecuteScheduled(alert, config)
      : this.shouldExecuteRecurring(alert, config);
  }

  private shouldExecuteRecurring(
    alert: EmailAlertConfig,
    config: EmailAlertFrequencyConfig,
  ): boolean {
    const now = new Date();
    // MED-BUG-04: honour the saved send window, days and quiet hours.
    if (!isWithinRecurringSendWindow(config, localClock(now))) return false;
    if (config.randomize) {
      const nextRunAt = config.randomizeNextRunAt
        ? new Date(config.randomizeNextRunAt)
        : null;
      if (nextRunAt && !Number.isNaN(nextRunAt.getTime())) {
        return now.getTime() >= nextRunAt.getTime();
      }
    }
    const interval = this.getRecurringIntervalMinutes(config);
    if (!alert.lastExecutedAt) return true;
    return now.getTime() - alert.lastExecutedAt.getTime() >= interval * 60_000;
  }

  private getRecurringIntervalMinutes(
    config: EmailAlertFrequencyConfig,
  ): number {
    if (!config.randomize) {
      return Math.max(1, Number(config.intervalMinutes) || 60);
    }

    const min = Math.max(1, Number(config.randomizeMinMinutes) || 1);
    const max = Math.max(min, Number(config.randomizeMaxMinutes) || min);
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  private scheduleNextRandomRun(alert: EmailAlertConfig) {
    if (
      alert.frequencyType !== EmailAlertFrequencyType.RECURRING ||
      !alert.frequencyConfig?.randomize
    ) {
      return;
    }

    const interval = this.getRecurringIntervalMinutes(alert.frequencyConfig);
    alert.frequencyConfig = {
      ...alert.frequencyConfig,
      randomizeNextRunAt: new Date(
        Date.now() + interval * 60_000,
      ).toISOString(),
    };
  }

  private mergeFrequencyConfig(
    config?: EmailAlertFrequencyConfig,
  ): EmailAlertFrequencyConfig {
    return {
      ...DEFAULT_FREQUENCY_CONFIG,
      ...(config ?? {}),
      quietHours: {
        ...(DEFAULT_FREQUENCY_CONFIG.quietHours ?? {}),
        ...(config?.quietHours ?? {}),
      },
    };
  }

  private hasFrequencyConfigured(config?: EmailAlertFrequencyConfig) {
    if (!config) return false;
    if (config.frequencyConfigured !== undefined) {
      return config.frequencyConfigured;
    }
    return Boolean(
      config.startTime || config.timeOfDay || config.intervalMinutes,
    );
  }

  private assertCanActivate(
    isActive: boolean,
    config?: EmailAlertFrequencyConfig,
  ) {
    if (isActive && !this.hasFrequencyConfigured(config)) {
      throw new BadRequestException(
        'Frequency setup is required before activating an email alert',
      );
    }
  }

  private assertFrequencyConfigValid(
    frequencyType: EmailAlertFrequencyType,
    config: EmailAlertFrequencyConfig,
  ) {
    const selectedDays = config.daysOfWeek ?? [];
    const quietHoursEnabled = config.quietHours?.enabled === true;
    const quietStart = this.parseTimeToMinutes(
      config.quietHours?.startTime ?? '',
    );
    const quietEnd = this.parseTimeToMinutes(config.quietHours?.endTime ?? '');

    if (
      config.maxAttempts !== undefined &&
      !this.isPositiveNumber(config.maxAttempts)
    ) {
      throw new BadRequestException('Max attempts must be greater than 0');
    }

    if (frequencyType === EmailAlertFrequencyType.RECURRING) {
      if (!config.startTime || !config.endTime) {
        throw new BadRequestException(
          'Alert start time and end time are required',
        );
      }
      const alertStart = this.parseTimeToMinutes(config.startTime ?? '');
      const alertEnd = this.parseTimeToMinutes(config.endTime ?? '');
      if (alertStart === null || alertEnd === null) {
        throw new BadRequestException(
          'Alert start time and end time must be valid',
        );
      }
      if (alertStart >= alertEnd) {
        throw new BadRequestException(
          'Alert end time must be after alert start time',
        );
      }
      if (
        !config.randomize &&
        !this.isMinuteRangeNumber(config.intervalMinutes)
      ) {
        throw new BadRequestException('Every minutes must be between 1 and 60');
      }
      if (config.randomize) {
        if (
          !this.isMinuteRangeNumber(config.randomizeMinMinutes) ||
          !this.isMinuteRangeNumber(config.randomizeMaxMinutes)
        ) {
          throw new BadRequestException(
            'Random min and max minutes must be between 1 and 60',
          );
        }
        if (
          Number(config.randomizeMinMinutes) >
          Number(config.randomizeMaxMinutes)
        ) {
          throw new BadRequestException(
            'Random min minutes cannot be greater than max minutes',
          );
        }
      }
    } else {
      if (!config.timeOfDay) {
        throw new BadRequestException('Scheduled time is required');
      }
      const scheduledTime = this.parseTimeToMinutes(config.timeOfDay);
      if (scheduledTime === null) {
        throw new BadRequestException('Scheduled time must be valid');
      }
      if (config.repeatType === 'monthly') {
        const monthlyDays = this.getMonthlyDays(config);
        if (!monthlyDays.length && !config.monthlyLastDay) {
          throw new BadRequestException(
            'Select at least one monthly date or last day of month',
          );
        }
        if (
          monthlyDays.some(
            (day) => !Number.isInteger(day) || day < 1 || day > 31,
          )
        ) {
          throw new BadRequestException(
            'Monthly dates must be between 1 and 31',
          );
        }
      }
    }

    if (
      (frequencyType === EmailAlertFrequencyType.RECURRING ||
        config.repeatType === 'weekly') &&
      selectedDays.length === 0
    ) {
      throw new BadRequestException('Select at least one day');
    }

    if (quietHoursEnabled) {
      if (!config.quietHours?.startTime || !config.quietHours?.endTime) {
        throw new BadRequestException(
          'Select quiet hours start and end before saving',
        );
      }
      if (quietStart === null || quietEnd === null) {
        throw new BadRequestException(
          'Quiet hours start and end must be valid',
        );
      }
      if (quietStart === quietEnd) {
        throw new BadRequestException(
          'Quiet hours start and end cannot be the same',
        );
      }
      if (quietStart > quietEnd && quietStart < EVENING_START_MINUTES) {
        throw new BadRequestException(
          'Overnight quiet hours must start at 18:00 or later',
        );
      }
      if (frequencyType === EmailAlertFrequencyType.RECURRING) {
        const alertStart = this.parseTimeToMinutes(config.startTime ?? '');
        const alertEnd = this.parseTimeToMinutes(config.endTime ?? '');
        if (
          alertStart !== null &&
          alertEnd !== null &&
          this.doTimeWindowsOverlap(alertStart, alertEnd, quietStart, quietEnd)
        ) {
          throw new BadRequestException(
            'Alert time window cannot overlap quiet hours',
          );
        }
      } else {
        const scheduledTime = this.parseTimeToMinutes(config.timeOfDay ?? '');
        if (
          scheduledTime !== null &&
          this.isMinuteWithinWindow(scheduledTime, quietStart, quietEnd)
        ) {
          throw new BadRequestException(
            'Scheduled time cannot be inside quiet hours',
          );
        }
      }
    }
  }

  private isPositiveNumber(value?: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
  }

  private isMinuteRangeNumber(value?: number): boolean {
    return this.isPositiveNumber(value) && value <= 60;
  }

  private getMonthlyDays(config: EmailAlertFrequencyConfig): number[] {
    if (Array.isArray(config.monthlyDays)) return config.monthlyDays;
    return config.dayOfMonth ? [config.dayOfMonth] : [];
  }

  private shouldExecuteScheduled(
    _alert: EmailAlertConfig,
    config: EmailAlertFrequencyConfig,
  ): boolean {
    // MED-BUG-04: evaluated in the organization's local time (America/Chicago
    // until the org time zone column lands), not the server's UTC clock.
    return isScheduledAlertDue(config, localClock(new Date()));
  }

  private async assertRecipientsAllowed(
    orgId: string,
    dto: Partial<CreateEmailAlertDto | UpdateEmailAlertDto>,
  ) {
    if (dto.manualUserIds?.length) {
      const count = await this.getUsersByIdsInOrg(orgId, dto.manualUserIds);
      if (count.length !== new Set(dto.manualUserIds).size) {
        throw new BadRequestException('One or more users are not in this org');
      }
    }
    if (dto.manualRoleIds?.length) {
      const roles = await this.roleRepository.findBy({
        id: In(dto.manualRoleIds),
      });
      if (roles.length !== new Set(dto.manualRoleIds).size) {
        throw new BadRequestException('One or more roles are invalid');
      }
    }
    if (dto.manualTagIds?.length) {
      const tags = await this.tagRepository.findBy({
        id: In(dto.manualTagIds),
        orgId,
        isActive: true,
        deletedAt: IsNull(),
      });
      if (tags.length !== new Set(dto.manualTagIds).size) {
        throw new BadRequestException(
          'One or more tags are invalid or not in this org',
        );
      }
    }
  }

  private async getOrgUsers(orgId: string): Promise<User[]> {
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .leftJoinAndSelect('user.role', 'role')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .getMany();
  }

  private async getUsersByIdsInOrg(
    orgId: string,
    ids: string[],
  ): Promise<User[]> {
    if (!ids.length) return [];
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .leftJoinAndSelect('user.role', 'role')
      .where('user.id IN (:...ids)', { ids })
      .andWhere('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .getMany();
  }

  private async getUsersByRoleIdsInOrg(
    orgId: string,
    roleIds: string[],
  ): Promise<User[]> {
    if (!roleIds.length) return [];
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .leftJoinAndSelect('user.role', 'role')
      .where('user.roleId IN (:...roleIds)', { roleIds })
      .andWhere('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .getMany();
  }

  private async getUsersByTagIdsInOrg(
    orgId: string,
    tagIds: string[],
  ): Promise<User[]> {
    if (!tagIds.length) return [];
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .leftJoinAndSelect('user.role', 'role')
      .innerJoin(
        TagAssignment,
        'ta',
        `ta.orgId = :orgId
          AND ta.tagId IN (:...tagIds)
          AND ta.deletedAt IS NULL
          AND (ta.expiresAt IS NULL OR ta.expiresAt > NOW())
          AND (
            (ta.subjectType = :userSubjectType AND ta.subjectId = user.id)
            OR (ta.subjectType = :roleSubjectType AND ta.subjectId = user.roleId)
          )`,
        {
          orgId,
          tagIds,
          userSubjectType: TagSubjectType.USER,
          roleSubjectType: TagSubjectType.ROLE,
        },
      )
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .distinct(true)
      .getMany();
  }

  private renderBody(
    body: string,
    recipient: ResolvedEmailRecipient,
    alert: EmailAlertConfig,
    context: Record<string, string> = {},
  ): string {
    const values: Record<string, string> = {
      name: recipient.name,
      email: recipient.email,
      alertName: alert.name,
      ...context,
    };

    return body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, key: string) => {
      const normalizedKey = key.trim();
      return values[normalizedKey] ?? match;
    });
  }

  private assertAllowedPlaceholders(body: string) {
    const invalid = new Set<string>();
    body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, key: string) => {
      const normalizedKey = key.trim();
      if (!ALLOWED_BODY_PLACEHOLDERS.has(normalizedKey)) {
        invalid.add(normalizedKey);
      }
      return match;
    });

    if (invalid.size) {
      throw new BadRequestException(
        `Unsupported placeholders: ${[...invalid].join(', ')}`,
      );
    }
  }

  private assertLowHoursPlaceholdersConfig(
    body: string,
    lowHoursThreshold?: number | string | null,
  ) {
    let usesLowHoursPlaceholders = false;
    body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, key: string) => {
      if (LOW_HOURS_ONLY_PLACEHOLDERS.has(key.trim())) {
        usesLowHoursPlaceholders = true;
      }
      return match;
    });

    if (!usesLowHoursPlaceholders) return;

    const threshold =
      lowHoursThreshold == null || lowHoursThreshold === ''
        ? NaN
        : Number(lowHoursThreshold);
    if (Number.isNaN(threshold)) {
      throw new BadRequestException(
        'Email body uses {{clientName}}, {{availableHours}}, or {{threshold}}. ' +
          'Set a Low Hours Threshold on this alert (those values are filled when a client drops below that threshold after a shift).',
      );
    }
    if (threshold < 0) {
      throw new BadRequestException('Low hours threshold cannot be negative.');
    }
  }

  private isMinuteWithinWindow(
    minute: number,
    start: number,
    end: number,
  ): boolean {
    if (start <= end) return minute >= start && minute <= end;
    return minute >= start || minute <= end;
  }

  private doTimeWindowsOverlap(
    firstStart: number,
    firstEnd: number,
    secondStart: number,
    secondEnd: number,
  ): boolean {
    return this.getTimeWindowSegments(firstStart, firstEnd).some(
      ([startA, endA]) =>
        this.getTimeWindowSegments(secondStart, secondEnd).some(
          ([startB, endB]) => startA <= endB && startB <= endA,
        ),
    );
  }

  private getTimeWindowSegments(
    start: number,
    end: number,
  ): [number, number][] {
    if (start <= end) return [[start, end]];
    return [
      [start, 1439],
      [0, end],
    ];
  }

  private parseTimeToMinutes(value: string): number | null {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  private isSameDay(a: Date, b: Date): boolean {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  async sendHardCodedAlert(
    orgId: string,
    alertKey: HardCodedEmailAlertKey,
    context: Record<string, string>,
    options?: HardCodedAlertSendOptions,
  ): Promise<number> {
    const definition = HARD_CODED_EMAIL_ALERTS[alertKey];
    const config = await this.hardCodedConfigRepository.findOne({
      where: { orgId, alertKey, isActive: true },
    });
    if (!config?.manualUserIds?.length) return 0;

    const subjectTemplate = resolveHardCodedTemplateText(
      config.subject,
      definition.subject,
    );
    const bodyTemplate = resolveHardCodedTemplateText(
      config.body,
      definition.body,
    );

    const targetUserIds = options?.recipientUserIds?.length
      ? options.recipientUserIds
      : config.manualUserIds;
    const recipients = await this.getUsersByIdsInOrg(orgId, targetUserIds);
    const emails = recipients.filter((user) => Boolean(user.email));
    const triggerBatchId = options?.triggerBatchId ?? randomUUID();
    let sentCount = 0;

    for (const recipient of emails) {
      const name =
        `${recipient.firstName ?? ''} ${recipient.lastName ?? ''}`.trim();
      const subject = this.renderHardCodedText(subjectTemplate, {
        ...context,
        name,
      });
      const bodyText = this.renderHardCodedText(bodyTemplate, {
        ...context,
        name,
      });
      const resolveUrl = context.resolveUrl ?? '';
      const html = this.buildHardCodedEmailHtml(
        bodyText,
        resolveUrl,
        definition.ctaLabel,
      );

      const log = await this.hardCodedDeliveryLogRepository.save(
        this.hardCodedDeliveryLogRepository.create({
          orgId,
          alertKey,
          triggerBatchId,
          sourceType: options?.sourceType ?? null,
          sourceId: options?.sourceId ?? null,
          context,
          userId: recipient.id,
          email: recipient.email,
          status: EmailAlertDeliveryStatus.PENDING,
        }),
      );

      try {
        await this.mailService.sendRawMail({
          to: recipient.email,
          subject,
          html,
          text: resolveUrl
            ? `${bodyText}\n\n${definition.ctaLabel}: ${resolveUrl}`
            : bodyText,
        });
        log.status = EmailAlertDeliveryStatus.SENT;
        log.sentAt = new Date();
        log.errorMessage = null;
        sentCount += 1;
      } catch (error) {
        log.status = EmailAlertDeliveryStatus.FAILED;
        log.errorMessage =
          error instanceof Error ? error.message : 'Unknown email send error';
      }

      await this.hardCodedDeliveryLogRepository.save(log);
    }

    return sentCount;
  }

  private renderHardCodedText(
    template: string,
    context: Record<string, string>,
  ): string {
    return template.replace(
      /\{\{(\w+)\}\}/g,
      (_, key: string) => context[key] ?? '',
    );
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private buildHardCodedEmailHtml(
    bodyText: string,
    resolveUrl?: string,
    ctaLabel = 'Open Request',
  ): string {
    const bodyHtml = bodyText
      .split('\n\n')
      .filter(Boolean)
      .map(
        (paragraph) =>
          `<p style="margin: 0 0 16px; font-size: 15px; color: #3d2a22; line-height: 26px;">${this.escapeHtml(paragraph).replace(/\n/g, '<br />')}</p>`,
      )
      .join('');

    const ctaHtml = resolveUrl
      ? `<table cellspacing="0" cellpadding="0" style="margin-top: 8px;">
          <tr>
            <td style="border-radius: 10px; background-image: linear-gradient(180deg, #e8784a 0%, #ff9966 100%);">
              <a href="${this.escapeHtml(resolveUrl)}" target="_blank" style="display: inline-block; padding: 12px 24px; font-size: 15px; font-weight: 700; color: #ffffff; text-decoration: none;">
                ${this.escapeHtml(ctaLabel)}
              </a>
            </td>
          </tr>
        </table>`
      : '';

    return `<!DOCTYPE html>
      <html>
      <body style="margin: 0; padding: 0; width: 100%; font-family: Arial, Helvetica, sans-serif; background-color: #fdf7f3; color: #3d2a22;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #fdf7f3; width: 100%;">
          <tr>
            <td align="center" style="padding: 24px 12px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="width: 100%; max-width: 600px; background: #ffffff; border: 1px solid #ecdcd1; border-radius: 12px;">
                <tr>
                  <td align="center" bgcolor="#ff9966" style="background-color: #ff9966; padding: 20px 24px; border-radius: 12px 12px 0 0; font-size: 20px; font-weight: 700; color: #ffffff;">
                    Unity
                  </td>
                </tr>
                <tr>
                  <td style="padding: 40px 35px;">
                    ${bodyHtml}
                    ${ctaHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>`;
  }
}
