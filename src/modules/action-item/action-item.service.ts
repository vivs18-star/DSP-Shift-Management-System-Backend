import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  Brackets,
  Repository,
  IsNull,
  Not,
  DataSource,
  In,
  EntityManager,
} from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  ActionItem,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemType,
  AlertType,
  DSPTaskType,
  TaskSource,
} from './entities/action-item.entity';
import { buildMileageClaimTaskKey } from './mileage-claim-task.util';
import { buildClockoutTimeChangeTaskKey } from './clockout-time-change-task.util';
import { ActionItemStatusHistory } from './entities/action-item-status-history.entity';
import { ALERT_TYPE_CONFIGS } from './alert-type.config';
import { alertTypesForDisplayGroup } from './alert-display-group.config';
import type { StaleCarePlanRenewalRow } from './care-plan-renewal.types';
import { ListActionItemsDto } from './dto/list-action-items.dto';
import { CompleteTaskDto } from './dto/complete-task.dto';
import { VerifyTaskDto, VerifyDecision } from './dto/verify-task.dto';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { RbacModule, Roles, UserStatus } from '@common/constants';
import {
  actionCenterNotificationChannel,
  withActionCenterDeepLink,
} from './utils/action-center-notification-deep-link.util';
import {
  DEFAULT_PREFERRED_LANGUAGE,
  type PreferredLanguage,
} from '@common/constants/preferred-language';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { TranslationService } from '@shared/translation/translation.service';
import {
  DEFAULT_GEOFENCE_RADIUS_KM,
  MAX_PLAUSIBLE_GEOFENCE_VIOLATION_KM,
} from '@common/constants/geofence.constants';
import { DEFAULT_GEOFENCE_SUGGESTION_CLOCK_IN_COUNT } from '@common/constants/geofence-suggestion.constants';
import {
  collectPatientGeofencePoints,
  isInsideGeofenceNet,
  isPlausibleGpsCoordinate,
  nearestGeofenceNetPoint,
  resolveEffectiveGeofenceRadiusKm,
} from '@common/utils/geofence-net.util';
import { SHIFT_STATUS } from '@common/constants';
import { Organization } from '@modules/organization/entities/organization.entity';
import {
  buildIncompleteShiftEscalationDedupKey,
  INCOMPLETE_SHIFT_ESCALATION_TYPE,
  WORKFLOW_TASK_ACTION,
} from './constants/escalation.constants';
import { GeofenceNotificationsService } from '@modules/geofence-notifications/geofence-notifications.service';

/** Geo-fence radius in km — used when organization settings are missing. */
const GEO_FENCE_RADIUS_KM = DEFAULT_GEOFENCE_RADIUS_KM;

/** Early start deviation threshold in minutes (clock-in before scheduled start). */
const START_EARLY_DEVIATION_MINUTES = parseInt(
  process.env.SHIFT_START_EARLY_DEVIATION_MINUTES ??
    String(
      ALERT_TYPE_CONFIGS[AlertType.START_TIME_DEVIATION]
        .earlyThresholdMinutes ?? 5,
    ),
  10,
);

/** Late start deviation threshold in minutes (clock-in after scheduled start). */
const START_LATE_DEVIATION_MINUTES = parseInt(
  process.env.SHIFT_START_LATE_DEVIATION_MINUTES ??
    String(
      ALERT_TYPE_CONFIGS[AlertType.START_TIME_DEVIATION].lateThresholdMinutes ??
        15,
    ),
  10,
);

/** Early end deviation threshold in minutes (clock-out before scheduled end). */
const END_EARLY_DEVIATION_MINUTES = parseInt(
  process.env.SHIFT_END_EARLY_DEVIATION_MINUTES ??
    String(
      ALERT_TYPE_CONFIGS[AlertType.END_TIME_DEVIATION].earlyThresholdMinutes ??
        15,
    ),
  10,
);

/** Late end deviation threshold in minutes (clock-out after scheduled end). */
const END_LATE_DEVIATION_MINUTES = parseInt(
  process.env.SHIFT_END_LATE_DEVIATION_MINUTES ??
    String(
      ALERT_TYPE_CONFIGS[AlertType.END_TIME_DEVIATION].lateThresholdMinutes ??
        15,
    ),
  10,
);

/** How many minutes past a scheduled-end before treating a visit as missing clock-out. */
const MISSING_CLOCK_OUT_MINUTES =
  ALERT_TYPE_CONFIGS[AlertType.MISSING_CLOCK_OUT].thresholdMinutes ?? 30;

@Injectable()
export class ActionItemService {
  private readonly logger = new Logger(ActionItemService.name);

  constructor(
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    @InjectRepository(ActionItemStatusHistory)
    private readonly statusHistoryRepository: Repository<ActionItemStatusHistory>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly notificationService: NotificationService,
    private readonly geofenceNotificationsService: GeofenceNotificationsService,
    private readonly translation: TranslationService,
    private readonly eventEmitter: EventEmitter2,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
  ) {}

  private async resolveViewerLanguage(
    userId?: string,
  ): Promise<PreferredLanguage> {
    if (!userId) {
      return DEFAULT_PREFERRED_LANGUAGE;
    }

    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, preferredLanguage: true },
    });

    return this.translation.resolveViewerLanguage(user?.preferredLanguage);
  }

  private async localizeActionItemsForViewer(
    rows: ActionItem[],
    viewerId?: string,
  ): Promise<ActionItem[]> {
    if (!viewerId || rows.length === 0) {
      return rows;
    }

    const viewerLanguage = await this.resolveViewerLanguage(viewerId);
    if (viewerLanguage === DEFAULT_PREFERRED_LANGUAGE) {
      return rows;
    }

    const sourceLanguage = DEFAULT_PREFERRED_LANGUAGE;
    const requests = rows.flatMap((item) => {
      const items: Array<{
        text: string;
        from: PreferredLanguage;
        to: PreferredLanguage;
      }> = [];
      const title = item.title?.trim() ?? '';
      const details = item.details?.trim() ?? '';

      if (title) {
        items.push({ text: title, from: sourceLanguage, to: viewerLanguage });
      }
      if (details) {
        items.push({ text: details, from: sourceLanguage, to: viewerLanguage });
      }

      return items;
    });

    if (requests.length === 0) {
      return rows;
    }

    const translatedByKey = await this.translation.translateMany(requests);

    return rows.map((item) => {
      const title = item.title ?? '';
      const details = item.details ?? '';
      const titleKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        title.trim(),
      );
      const detailsKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        details.trim(),
      );

      return {
        ...item,
        title: translatedByKey.get(titleKey) ?? title,
        details: translatedByKey.get(detailsKey) ?? details,
      };
    });
  }

  async createCarePlanVersionUpdateAlerts(params: {
    orgId: string;
    templateId: string;
    templateName: string;
    publishedVersion: number;
  }): Promise<void> {
    const { orgId, templateId, templateName, publishedVersion } = params;
    if (!orgId || !templateId || publishedVersion <= 0) return;

    type StaleClientIdRow = { client_id: string | null };
    const staleRows = await this.dataSource.query<StaleClientIdRow[]>(
      `
        SELECT active.client_id
        FROM (
          SELECT DISTINCT ON (fs.entity_id)
            fs.entity_id AS client_id,
            ftv.version AS submitted_version
          FROM form_submissions fs
          INNER JOIN form_template_versions ftv ON ftv.id = fs.template_version_id
          WHERE fs.org_id = $1
            AND fs.template_id = $2
            AND fs.entity_type = 'CLIENT'
            AND fs.deleted_at IS NULL
          ORDER BY fs.entity_id, fs.created_at DESC
        ) active
        WHERE active.submitted_version < $3
      `,
      [orgId, templateId, publishedVersion],
    );

    const staleClientIds = staleRows
      .map((row) => row.client_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    if (staleClientIds.length === 0) return;

    const clients = await this.patientRepository.find({
      where: { orgId, id: In(staleClientIds) },
      select: ['id', 'firstName', 'lastName'],
    });
    const clientNameById = new Map(
      clients.map((client) => [
        client.id,
        `${client.firstName ?? ''} ${client.lastName ?? ''}`.trim() || 'Client',
      ]),
    );

    const cfg = ALERT_TYPE_CONFIGS[AlertType.CARE_PLAN_VERSION_UPDATED];
    for (const clientId of staleClientIds) {
      const clientName = clientNameById.get(clientId) ?? 'Client';
      const details = `${templateName} was updated to v${publishedVersion} for ${clientName}. Open Client Management and resubmit the care plan.`;

      const existing = await this.actionItemRepository.findOne({
        where: {
          orgId,
          alertType: AlertType.CARE_PLAN_VERSION_UPDATED,
          clientId,
          status: ActionItemStatus.PENDING,
          details,
        },
        select: ['id'],
      });
      if (existing) continue;

      await this.actionItemRepository.save(
        this.actionItemRepository.create({
          orgId,
          alertType: AlertType.CARE_PLAN_VERSION_UPDATED,
          title: cfg.defaultTitle,
          details,
          visitId: null,
          dspId: null,
          clientId,
          priority: cfg.defaultPriority ?? ActionItemPriority.MEDIUM,
        }),
      );
    }

    await this.notifyAdminsCarePlanVersionUpdate({
      orgId,
      templateName,
      publishedVersion,
      staleClientIds,
      clientNameById,
      defaultTitle: cfg.defaultTitle,
    });
  }

  private async notifyAdminsCarePlanVersionUpdate(params: {
    orgId: string;
    templateName: string;
    publishedVersion: number;
    staleClientIds: string[];
    clientNameById: Map<string, string>;
    defaultTitle: string;
  }): Promise<void> {
    const {
      orgId,
      templateName,
      publishedVersion,
      staleClientIds,
      clientNameById,
      defaultTitle,
    } = params;
    if (staleClientIds.length === 0) return;

    try {
      const adminUsers = await this.userRepository
        .createQueryBuilder('user')
        .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
          orgId,
        })
        .innerJoin('user.role', 'role')
        .where('user.deletedAt IS NULL')
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('role.slug IN (:...slugs)', {
          slugs: [Roles.ADMIN, Roles.SUPERADMIN],
        })
        .getMany();

      if (adminUsers.length === 0) return;

      const payloads = staleClientIds.flatMap((clientId) => {
        const clientName = clientNameById.get(clientId) ?? 'Client';
        const message = `${templateName} was updated to v${publishedVersion} for ${clientName}. Open Client Management and resubmit the care plan.`;
        return adminUsers.map((user) => ({
          userId: user.id,
          event: NotificatinEvent.CARE_PLAN_VERSION_UPDATED,
          title: defaultTitle,
          message,
          status: NotificationStatus.UNREAD,
        }));
      });

      if (payloads.length > 0) {
        await this.notificationService.saveAndEmitBulkNotifications(payloads);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to send care plan version notifications for org ${orgId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async evaluateCarePlanRenewalTasks(
    orgId: string,
    renewalDays: number,
  ): Promise<{ createdCount: number; skippedCount: number }> {
    if (!orgId || renewalDays <= 0) {
      return { createdCount: 0, skippedCount: 0 };
    }

    const staleRows = await this.findStaleCarePlanRenewals(orgId, renewalDays);
    if (staleRows.length === 0) {
      return { createdCount: 0, skippedCount: 0 };
    }

    const cfg = ALERT_TYPE_CONFIGS[AlertType.CARE_PLAN_RENEWAL_DUE];
    let createdCount = 0;
    let skippedCount = 0;

    for (const row of staleRows) {
      const templateId = row.templateId;
      if (!templateId) continue;

      const existing = await this.findPendingCarePlanRenewalTask(
        orgId,
        templateId,
      );
      if (existing) {
        skippedCount += 1;
        continue;
      }

      const versionCreatedAt =
        row.versionCreatedAt instanceof Date
          ? row.versionCreatedAt
          : new Date(row.versionCreatedAt);
      const formattedDate = versionCreatedAt.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      const clientCount = Number(row.applicableClientCount) || 0;
      const clientScope =
        clientCount === 1
          ? '1 applicable client'
          : `${clientCount} applicable clients`;

      const details = `Care plan "${row.templateName}" (v${row.versionNumber}) was created on ${formattedDate} and has not been renewed in ${renewalDays} days. It applies to ${clientScope}. Create a new version in Form Builder.`;

      const context = {
        templateId,
        templateVersionId: row.templateVersionId,
        templateName: row.templateName,
        versionNumber: row.versionNumber,
        versionCreatedAt: versionCreatedAt.toISOString(),
        applicableClientCount: clientCount,
      };

      const actionItem = await this.actionItemRepository.save(
        this.actionItemRepository.create({
          orgId,
          type: ActionItemType.TASK,
          alertType: AlertType.CARE_PLAN_RENEWAL_DUE,
          title: cfg.defaultTitle,
          details,
          visitId: null,
          dspId: null,
          clientId: null,
          context,
          priority: cfg.defaultPriority ?? ActionItemPriority.HIGH,
        }),
      );
      createdCount += 1;

      try {
        await this.notifyActionCenterAlertCreated(
          orgId,
          cfg.defaultTitle,
          actionItem.id,
        );
      } catch (error) {
        this.logger.warn(
          `Failed to send care plan renewal notification for action item ${actionItem.id}: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }

    return { createdCount, skippedCount };
  }

  private async findPendingCarePlanRenewalTask(
    orgId: string,
    templateId: string,
  ) {
    return this.actionItemRepository
      .createQueryBuilder('actionItem')
      .where('actionItem.orgId = :orgId', { orgId })
      .andWhere('actionItem.alertType = :alertType', {
        alertType: AlertType.CARE_PLAN_RENEWAL_DUE,
      })
      .andWhere('actionItem.status IN (:...statuses)', {
        statuses: [ActionItemStatus.PENDING, ActionItemStatus.ACKNOWLEDGED],
      })
      .andWhere(`"actionItem"."context"->>'templateId' = :templateId`, {
        templateId,
      })
      .getOne();
  }

  private async findStaleCarePlanRenewals(
    orgId: string,
    renewalDays: number,
  ): Promise<StaleCarePlanRenewalRow[]> {
    if (!orgId || renewalDays <= 0) return [];

    return this.dataSource.query(
      `
        SELECT
          ft.id AS "templateId",
          ftv.id AS "templateVersionId",
          ft.name AS "templateName",
          ftv.version AS "versionNumber",
          ftv.created_at AS "versionCreatedAt",
          (
            SELECT COUNT(*)::int
            FROM patients p
            WHERE p.org_id = ft.org_id
              AND p.deleted_at IS NULL
              AND (
                ft.target_all_entities = true
                OR p.id = ANY(ft.target_entity_ids)
              )
          ) AS "applicableClientCount"
        FROM form_templates ft
        INNER JOIN form_template_versions ftv
          ON ftv.template_id = ft.id
          AND ftv.version = ft.current_version
          AND ftv.status = 'PUBLISHED'
        WHERE ft.org_id = $1
          AND ft.template_type = 'CARE_PLAN'
          AND ft.status = 'PUBLISHED'
          AND ft.deleted_at IS NULL
          AND ft.current_version > 0
          AND ftv.created_at <= NOW() - ($2 || ' days')::interval
          AND EXISTS (
            SELECT 1
            FROM patients p
            WHERE p.org_id = ft.org_id
              AND p.deleted_at IS NULL
              AND (
                ft.target_all_entities = true
                OR p.id = ANY(ft.target_entity_ids)
              )
          )
        ORDER BY ftv.created_at ASC, ft.name ASC
      `,
      [orgId, String(renewalDays)],
    );
  }

  async markCarePlanRenewalInProgress(
    id: string,
    orgId: string,
    userId: string,
  ) {
    const item = await this.actionItemRepository.findOne({
      where: { id, orgId },
    });
    if (!item) {
      throw new NotFoundException('Action item not found');
    }
    if (item.alertType !== AlertType.CARE_PLAN_RENEWAL_DUE) {
      throw new BadRequestException(
        'Only care plan renewal tasks can start renewal',
      );
    }
    if (item.status === ActionItemStatus.COMPLETED) {
      throw new BadRequestException('This renewal task is already completed');
    }

    const context = {
      ...(item.context ?? {}),
      renewalInProgress: true,
      renewalStartedAt: new Date().toISOString(),
    };

    item.context = context;
    if (item.status === ActionItemStatus.PENDING) {
      item.status = ActionItemStatus.ACKNOWLEDGED;
      item.acknowledgedBy = userId;
      item.acknowledgedAt = new Date();
    }

    const saved = await this.actionItemRepository.save(item);
    return successResponse(saved, 'Care plan renewal started');
  }

  async resolveCarePlanRenewalTasks(params: {
    orgId: string;
    templateId: string;
  }): Promise<number> {
    const { orgId, templateId } = params;
    if (!orgId || !templateId) return 0;

    const pending = await this.actionItemRepository
      .createQueryBuilder('actionItem')
      .where('actionItem.orgId = :orgId', { orgId })
      .andWhere('actionItem.alertType = :alertType', {
        alertType: AlertType.CARE_PLAN_RENEWAL_DUE,
      })
      .andWhere('actionItem.status IN (:...statuses)', {
        statuses: [ActionItemStatus.PENDING, ActionItemStatus.ACKNOWLEDGED],
      })
      .andWhere(`"actionItem"."context"->>'templateId' = :templateId`, {
        templateId,
      })
      .getMany();

    if (pending.length === 0) return 0;

    const now = new Date();
    for (const item of pending) {
      item.status = ActionItemStatus.COMPLETED;
      item.acknowledgedAt = now;
      item.context = {
        ...(item.context ?? {}),
        renewalInProgress: false,
        renewalCompletedAt: now.toISOString(),
      };
    }
    await this.actionItemRepository.save(pending);
    return pending.length;
  }

  async findAll(
    orgId: string,
    filters: ListActionItemsDto,
    caller?: AuthTokenPayload,
  ) {
    const scopedFilters = { ...filters };
    const dspCallerId = caller?.role === Roles.DSP ? caller.id : undefined;
    if (dspCallerId) {
      // DSP users are always scoped to their own records. Ignore incoming
      // identity filters so callers cannot over-constrain or override scope.
      delete scopedFilters.dspId;
      delete scopedFilters.assignedToId;
    }

    const page = Math.max(1, Number(scopedFilters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(scopedFilters.limit) || 20));
    const skip = (page - 1) * limit;
    const all = scopedFilters.all === true;

    const qb = this.actionItemRepository
      .createQueryBuilder('actionItem')
      .leftJoinAndSelect('actionItem.visit', 'visit')
      .leftJoinAndSelect('actionItem.dsp', 'dsp')
      .leftJoinAndSelect('actionItem.client', 'client')
      .leftJoinAndSelect('actionItem.assignedGroup', 'assignedGroup')
      .leftJoinAndSelect('actionItem.assignedTo', 'assignedTo')
      .where('actionItem.orgId = :orgId', { orgId });

    if (dspCallerId) {
      const groupMembershipSubQuery = this.dataSource
        .createQueryBuilder()
        .subQuery()
        .select('gm.groupId')
        .from(GroupMember, 'gm')
        .where('gm.userId = :dspCallerId')
        .getQuery();
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('actionItem.dspId = :dspCallerId', { dspCallerId })
            .orWhere('actionItem.assignedToId = :dspCallerId', { dspCallerId })
            .orWhere(
              `actionItem.assignedGroupId IN ${groupMembershipSubQuery}`,
              { dspCallerId },
            );
        }),
      );
      qb.andWhere(
        `COALESCE("actionItem"."context"->>'actionType', '') != :escalationAction`,
        { escalationAction: WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT },
      );
    }

    if (scopedFilters.type)
      qb.andWhere('actionItem.type = :type', scopedFilters);
    if (scopedFilters.alertType) {
      qb.andWhere('actionItem.alertType = :alertType', scopedFilters);
    }
    if (scopedFilters.alertGroup) {
      const groupTypes = alertTypesForDisplayGroup(scopedFilters.alertGroup);
      if (groupTypes.length) {
        qb.andWhere('actionItem.alertType IN (:...alertGroupTypes)', {
          alertGroupTypes: groupTypes,
        });
      }
    }
    if (scopedFilters.status) {
      qb.andWhere('actionItem.status = :status', scopedFilters);
    }
    if (scopedFilters.priority) {
      qb.andWhere('actionItem.priority = :priority', scopedFilters);
    }
    if (scopedFilters.visitId) {
      qb.andWhere('actionItem.visitId = :visitId', scopedFilters);
    }
    if (scopedFilters.dspId) {
      qb.andWhere('actionItem.dspId = :dspId', scopedFilters);
    }
    if (scopedFilters.clientId) {
      qb.andWhere('actionItem.clientId = :clientId', scopedFilters);
    }
    if (scopedFilters.assignedToId) {
      qb.andWhere('actionItem.assignedToId = :assignedToId', scopedFilters);
    }
    if (scopedFilters.taskType) {
      qb.andWhere('actionItem.taskType = :taskType', scopedFilters);
    }
    if (scopedFilters.requiresVerification !== undefined) {
      qb.andWhere(
        'actionItem.requiresVerification = :requiresVerification',
        scopedFilters,
      );
    }
    if (scopedFilters.verifierId) {
      qb.andWhere('actionItem.verifierId = :verifierId', scopedFilters);
    }
    if (scopedFilters.taskSource) {
      qb.andWhere('actionItem.taskSource = :taskSource', scopedFilters);
    }
    if (scopedFilters.taskKey) {
      qb.andWhere('actionItem.taskKey = :taskKey', scopedFilters);
    }

    const search = scopedFilters.search?.trim();
    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('actionItem.title ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('actionItem.details ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere(
              "CONCAT(client.firstName, ' ', client.lastName) ILIKE :search",
              { search: `%${search}%` },
            )
            .orWhere("CONCAT(dsp.firstName, ' ', dsp.lastName) ILIKE :search", {
              search: `%${search}%`,
            });
        }),
      );
    }

    if (scopedFilters.startDate) {
      qb.andWhere('actionItem.createdAt >= :startDate', {
        startDate: new Date(scopedFilters.startDate),
      });
    }

    if (scopedFilters.endDate) {
      qb.andWhere('actionItem.createdAt <= :endDate', {
        endDate: new Date(scopedFilters.endDate),
      });
    }

    if (scopedFilters.relatedType && scopedFilters.relatedName) {
      const relatedName = `%${scopedFilters.relatedName.trim()}%`;
      if (scopedFilters.relatedType === 'client') {
        qb.andWhere(
          "CONCAT(client.firstName, ' ', client.lastName) ILIKE :relatedName",
          { relatedName },
        );
      } else if (scopedFilters.relatedType === 'dsp') {
        qb.andWhere(
          "CONCAT(dsp.firstName, ' ', dsp.lastName) ILIKE :relatedName",
          { relatedName },
        );
      }
    }

    if (scopedFilters.assignedType && scopedFilters.assignedName) {
      const assignedName = `%${scopedFilters.assignedName.trim()}%`;
      if (scopedFilters.assignedType === 'user') {
        qb.andWhere(
          "CONCAT(assignedTo.firstName, ' ', assignedTo.lastName) ILIKE :assignedName",
          { assignedName },
        );
      } else if (scopedFilters.assignedType === 'group') {
        qb.andWhere('assignedGroup.name ILIKE :assignedName', {
          assignedName,
        });
      }
    }

    const validSortColumns: Record<string, string> = {
      createdAt: 'actionItem.createdAt',
      updatedAt: 'actionItem.updatedAt',
      priority: 'actionItem.priority',
      status: 'actionItem.status',
      type: 'actionItem.type',
      alertType: 'actionItem.alertType',
      client: 'client.firstName',
      dsp: 'dsp.firstName',
      assignedTo: 'assignedTo.firstName',
    };
    const orderColumn =
      validSortColumns[scopedFilters.sortColumn ?? 'createdAt'] ??
      'actionItem.createdAt';
    const order =
      scopedFilters.sortOrder?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    qb.orderBy(orderColumn, order);
    if (orderColumn !== 'actionItem.createdAt') {
      qb.addOrderBy('actionItem.createdAt', 'DESC');
    }

    const total = await qb.clone().getCount();
    const rows = await (all ? qb : qb.skip(skip).take(limit)).getMany();
    const localizedRows = await this.localizeActionItemsForViewer(
      rows,
      caller?.id,
    );

    return successResponse(
      {
        rows: localizedRows,
        total,
        ...(all ? {} : { page, limit, hasMore: skip + rows.length < total }),
      },
      'Action items fetched successfully',
    );
  }

  async findOne(id: string, orgId: string, caller?: AuthTokenPayload) {
    const qb = this.actionItemRepository
      .createQueryBuilder('actionItem')
      .leftJoinAndSelect('actionItem.visit', 'visit')
      .leftJoinAndSelect('actionItem.dsp', 'dsp')
      .leftJoinAndSelect('actionItem.client', 'client')
      .leftJoinAndSelect('actionItem.assignedGroup', 'assignedGroup')
      .leftJoinAndSelect('actionItem.assignedTo', 'assignedTo')
      .where('actionItem.orgId = :orgId', { orgId })
      .andWhere('actionItem.id = :id', { id });

    const dspCallerId = caller?.role === Roles.DSP ? caller.id : undefined;
    if (dspCallerId) {
      const groupMembershipSubQuery = this.dataSource
        .createQueryBuilder()
        .subQuery()
        .select('gm.groupId')
        .from(GroupMember, 'gm')
        .where('gm.userId = :dspCallerId')
        .getQuery();
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('actionItem.dspId = :dspCallerId', { dspCallerId })
            .orWhere('actionItem.assignedToId = :dspCallerId', { dspCallerId })
            .orWhere(
              `actionItem.assignedGroupId IN ${groupMembershipSubQuery}`,
              { dspCallerId },
            );
        }),
      );
    }

    const item = await qb.getOne();
    if (!item) {
      throw new NotFoundException(`ActionItem ${id} not found`);
    }

    const [localized] = await this.localizeActionItemsForViewer(
      [item],
      caller?.id,
    );

    return successResponse(localized, 'Action item fetched successfully');
  }

  async acknowledge(id: string, actorUserId: string): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({ where: { id } });
    if (!item) throw new NotFoundException(`ActionItem ${id} not found`);

    item.status = ActionItemStatus.ACKNOWLEDGED;
    item.acknowledgedBy = actorUserId;
    item.acknowledgedAt = new Date();

    return this.actionItemRepository.save(item);
  }

  async complete(id: string, actorUserId: string): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({ where: { id } });
    if (!item) throw new NotFoundException(`ActionItem ${id} not found`);
    if (item.type !== ActionItemType.TASK) {
      throw new BadRequestException('Only task items can be completed');
    }

    item.status = ActionItemStatus.COMPLETED;
    item.acknowledgedBy = actorUserId;
    item.acknowledgedAt = new Date();

    return this.actionItemRepository.save(item);
  }

  async evaluateGeoFenceAlert(
    visit: Visit,
    currentLocation?: { latitude: number; longitude: number },
  ): Promise<void> {
    const visitLat = Number(currentLocation?.latitude ?? visit.latitude);
    const visitLng = Number(currentLocation?.longitude ?? visit.longitude);
    if (!Number.isFinite(visitLat) || !Number.isFinite(visitLng)) return;
    if (!isPlausibleGpsCoordinate(visitLat, visitLng)) {
      this.logger.warn(
        `[GeoFence] Skipping alert for visit ${visit.id}: DSP coordinates are not plausible (${visitLat}, ${visitLng}).`,
      );
      await this.resolveImplausibleGeoFenceAlerts(visit.id);
      return;
    }

    const patient =
      visit.patient ??
      (visit.clientId
        ? await this.patientRepository.findOne({
            where: { id: visit.clientId },
          })
        : null);
    if (!patient) return;

    let points = collectPatientGeofencePoints(patient);
    const hasPrimary =
      patient.patientLatitude != null && patient.patientLongitude != null;
    if (!hasPrimary) {
      const geo = await this.geocodePatientAddress(patient);
      if (geo) {
        points = collectPatientGeofencePoints({
          ...patient,
          patientLatitude: geo.lat,
          patientLongitude: geo.lon,
        });
      }
    }

    if (points.length === 0) return;

    const org = await this.organizationRepository.findOne({
      where: { id: visit.orgId },
    });
    const dspOverride =
      visit.dspId && visit.orgId
        ? await this.orgUserRepository?.findOne({
            where: { orgId: visit.orgId, userId: visit.dspId },
          })
        : null;
    const radiusKm = this.resolveGeofenceRadiusKm(org, dspOverride);

    const nearest = nearestGeofenceNetPoint(visitLat, visitLng, points);
    if (!nearest || nearest.distanceKm <= radiusKm) return;

    const distKm = nearest.distanceKm;
    if (distKm > MAX_PLAUSIBLE_GEOFENCE_VIOLATION_KM) {
      this.logger.warn(
        `[GeoFence] Skipping alert for visit ${visit.id}: distance ${distKm.toFixed(2)} km exceeds plausible max ${MAX_PLAUSIBLE_GEOFENCE_VIOLATION_KM} km (likely bad GPS or client pin).`,
      );
      await this.resolveImplausibleGeoFenceAlerts(visit.id);
      return;
    }

    const zoneLabel = nearest.point.label ? ` "${nearest.point.label}"` : '';
    const cfg = ALERT_TYPE_CONFIGS[AlertType.GEO_FENCE_VIOLATION];
    const isPeriodicCheck = Boolean(currentLocation);
    const details = isPeriodicCheck
      ? `DSP left the safe net (${distKm.toFixed(2)} km from nearest safe zone${zoneLabel}; limit: ${radiusKm.toFixed(2)} km).`
      : `DSP clocked in ${distKm.toFixed(2)} km from nearest safe zone${zoneLabel} (limit: ${radiusKm.toFixed(2)} km).`;
    try {
      let actionItemId = await this.upsertAlert({
        orgId: visit.orgId,
        alertType: AlertType.GEO_FENCE_VIOLATION,
        title: cfg.defaultTitle,
        details,
        visitId: visit.id,
        dspId: visit.dspId,
        clientId: visit.clientId,
        priority: cfg.defaultPriority,
      });

      if (!actionItemId) {
        actionItemId = await this.findGeoFenceViolationActionItemId(
          visit.orgId,
          visit.id,
        );
      }

      if (actionItemId) {
        const visitForDispatch =
          visit.patient && visit.dsp
            ? visit
            : await this.visitRepository.findOne({
                where: { id: visit.id },
                relations: ['patient', 'dsp'],
              });

        if (visitForDispatch) {
          void this.geofenceNotificationsService
            .dispatchForGeoFenceViolation({
              visit: visitForDispatch,
              distanceKm: distKm,
              actionItemId,
            })
            .catch((err) =>
              this.logger.warn(
                `[GeoFence] notification dispatch failed for visit ${visit.id}: ${
                  err instanceof Error ? err.message : String(err)
                }`,
              ),
            );
        }
      }
    } catch (err) {
      this.logger.error(
        `[GeoFence] upsertAlert failed for visit ${visit.id}: ${err}`,
      );
    }
  }

  private async findGeoFenceViolationActionItemId(
    orgId: string,
    visitId: string,
  ): Promise<string | null> {
    const existing = await this.actionItemRepository.findOne({
      where: {
        orgId,
        visitId,
        alertType: AlertType.GEO_FENCE_VIOLATION,
      },
      select: ['id'],
    });
    return existing?.id ?? null;
  }

  /** Auto-clear open GEO alerts when GPS/distance is implausible (bad pin / null island). */
  private async resolveImplausibleGeoFenceAlerts(
    visitId: string,
  ): Promise<void> {
    const open = await this.actionItemRepository.find({
      where: {
        visitId,
        alertType: AlertType.GEO_FENCE_VIOLATION,
        status: ActionItemStatus.PENDING,
      },
      select: ['id'],
    });
    if (open.length === 0) return;

    await this.actionItemRepository.update(
      { id: In(open.map((a) => a.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
      },
    );

    this.logger.log(
      `Resolved ${open.length} implausible GEO_FENCE_VIOLATION alert(s) for visit ${visitId}`,
    );
  }

  /**
   * Returns true when a geofence suggestion alert was already sent for the
   * current threshold cycle (same org geofenceSuggestionClockInCount value).
   */
  private hasGeofenceSuggestionAlertedForThreshold(
    alert: ActionItem | null | undefined,
    threshold: number,
  ): boolean {
    if (!alert) return false;

    const alertedThreshold = Number(alert.context?.alertThreshold);
    return Number.isFinite(alertedThreshold) && alertedThreshold === threshold;
  }

  /**
   * Clears threshold-cycle state on existing geofence suggestion alerts so a
   * SuperAdmin threshold change can trigger a fresh alert cycle on the next
   * clock-in that reaches the updated count.
   */
  async resetGeofenceSuggestionThresholdCycle(orgId: string): Promise<void> {
    await this.dataSource.query(
      `
        UPDATE action_items
        SET context = context - 'alertThreshold' - 'lastNotifiedClockInCount'
        WHERE org_id = $1
          AND alert_type = $2
      `,
      [orgId, AlertType.GEOFENCE_SUGGESTION],
    );
  }

  /**
   * Notify admins when a DSP repeatedly clocks in within the org geofence radius
   * of the same area (away from the client's registered geofence).
   * Stored as ALERT (Acknowledge only). Sends once per threshold cycle; further
   * clock-ins are suppressed until SuperAdmin changes geofenceSuggestionClockInCount.
   */
  async evaluateRepeatedClockInGeofenceSuggestion(visit: Visit): Promise<void> {
    if (
      visit.latitude == null ||
      visit.longitude == null ||
      !visit.clientId ||
      !visit.dspId ||
      !visit.startedAt ||
      visit.endedAt
    ) {
      return;
    }

    if (visit.status && visit.status !== SHIFT_STATUS.RUNNING) {
      return;
    }

    const org = await this.organizationRepository.findOne({
      where: { id: visit.orgId },
    });
    if (!org) return;

    const radiusKm = this.resolveGeofenceRadiusKm(org);
    const threshold =
      Number(org.geofenceSuggestionClockInCount) ||
      DEFAULT_GEOFENCE_SUGGESTION_CLOCK_IN_COUNT;
    const cycleStartedAt = org.geofenceSuggestionCycleStartedAt
      ? new Date(org.geofenceSuggestionCycleStartedAt)
      : null;

    const currentLat = Number(visit.latitude);
    const currentLon = Number(visit.longitude);

    const recentVisits = await this.visitRepository.find({
      where: {
        orgId: visit.orgId,
        clientId: visit.clientId,
        dspId: visit.dspId,
        latitude: Not(IsNull()),
        longitude: Not(IsNull()),
        startedAt: Not(IsNull()),
      },
      order: { startedAt: 'DESC' },
      take: 100,
      select: ['id', 'latitude', 'longitude', 'startedAt'],
    });

    const clusterVisits = recentVisits.filter((v) => {
      if (
        cycleStartedAt &&
        v.startedAt &&
        new Date(v.startedAt) < cycleStartedAt
      ) {
        return false;
      }

      const distKm = this.haversineDistance(
        currentLat,
        currentLon,
        Number(v.latitude),
        Number(v.longitude),
      );
      return distKm <= radiusKm;
    });

    if (clusterVisits.length < threshold) return;

    const suggestedLat =
      clusterVisits.reduce((sum, v) => sum + Number(v.latitude), 0) /
      clusterVisits.length;
    const suggestedLon =
      clusterVisits.reduce((sum, v) => sum + Number(v.longitude), 0) /
      clusterVisits.length;

    let patient = visit.patient;
    if (!patient && visit.clientId) {
      patient = (await this.patientRepository.findOne({
        where: { id: visit.clientId },
      })) as Visit['patient'];
    }

    if (
      patient &&
      (patient.patientLatitude == null || patient.patientLongitude == null)
    ) {
      const geo = await this.geocodePatientAddress(patient);
      if (geo) {
        patient = {
          ...patient,
          patientLatitude: geo.lat,
          patientLongitude: geo.lon,
        };
      }
    }

    const netPoints = collectPatientGeofencePoints(patient);
    if (isInsideGeofenceNet(suggestedLat, suggestedLon, netPoints, radiusKm)) {
      return;
    }

    const patientGeofenceLat =
      patient?.patientLatitude != null ? Number(patient.patientLatitude) : null;
    const patientGeofenceLng =
      patient?.patientLongitude != null
        ? Number(patient.patientLongitude)
        : null;

    const latestAlert = await this.actionItemRepository.findOne({
      where: {
        orgId: visit.orgId,
        clientId: visit.clientId,
        dspId: visit.dspId,
        alertType: AlertType.GEOFENCE_SUGGESTION,
      },
      order: { createdAt: 'DESC' },
    });

    if (this.hasGeofenceSuggestionAlertedForThreshold(latestAlert, threshold)) {
      return;
    }

    const cfg = ALERT_TYPE_CONFIGS[AlertType.GEOFENCE_SUGGESTION];
    const radiusDisplay = `${Number(org.geofenceTolerance)} ${org.geofenceToleranceUnit}`;
    const details =
      `User continues to clock in within this area, add a geofence here? ` +
      `${clusterVisits.length} clock-ins within ${radiusDisplay} of each other. ` +
      `Suggested pin: ${suggestedLat.toFixed(6)}, ${suggestedLon.toFixed(6)}.`;

    const context: Record<string, unknown> = {
      suggestedLatitude: suggestedLat,
      suggestedLongitude: suggestedLon,
      clockInCount: clusterVisits.length,
      radiusValue: Number(org.geofenceTolerance),
      radiusUnit: org.geofenceToleranceUnit,
      visitIds: clusterVisits.map((v) => v.id),
    };

    if (patientGeofenceLat != null) {
      context.patientGeofenceLatitude = patientGeofenceLat;
    }

    if (patientGeofenceLng != null) {
      context.patientGeofenceLongitude = patientGeofenceLng;
    }

    context.alertThreshold = threshold;

    const pendingAlert = await this.actionItemRepository.findOne({
      where: {
        orgId: visit.orgId,
        clientId: visit.clientId,
        dspId: visit.dspId,
        alertType: AlertType.GEOFENCE_SUGGESTION,
        status: ActionItemStatus.PENDING,
      },
      order: { createdAt: 'DESC' },
    });

    if (pendingAlert) {
      await this.actionItemRepository.update(pendingAlert.id, {
        type: ActionItemType.ALERT,
        title: cfg.defaultTitle,
        details,
        visitId: visit.id,
        priority: cfg.defaultPriority,
        context: context as QueryDeepPartialEntity<Record<
          string,
          unknown
        > | null>,
      });
      await this.notifyActionCenterAlertCreated(
        visit.orgId,
        cfg.defaultTitle,
        pendingAlert.id,
      );
      return;
    }

    if (latestAlert) {
      await this.actionItemRepository.update(latestAlert.id, {
        type: ActionItemType.ALERT,
        status: ActionItemStatus.PENDING,
        title: cfg.defaultTitle,
        details,
        visitId: visit.id,
        priority: cfg.defaultPriority,
        acknowledgedBy: null,
        acknowledgedAt: null,
        context: context as QueryDeepPartialEntity<Record<
          string,
          unknown
        > | null>,
      });
      await this.notifyActionCenterAlertCreated(
        visit.orgId,
        cfg.defaultTitle,
        latestAlert.id,
      );
      return;
    }

    try {
      await this.upsertAlert({
        orgId: visit.orgId,
        alertType: AlertType.GEOFENCE_SUGGESTION,
        title: cfg.defaultTitle,
        details,
        visitId: visit.id,
        dspId: visit.dspId,
        clientId: visit.clientId,
        priority: cfg.defaultPriority,
        context,
      });
    } catch (err) {
      this.logger.error(
        `[GeofenceSuggestion] upsertAlert failed for visit ${visit.id}: ${err}`,
      );
    }
  }

  async evaluateStartDeviationAlert(visit: Visit): Promise<void> {
    if (!visit.scheduledStartAt || !visit.startedAt) return;

    const signedDiffMinutes =
      (new Date(visit.startedAt).getTime() -
        new Date(visit.scheduledStartAt).getTime()) /
      60_000;
    const isEarly = signedDiffMinutes < 0;
    const absDiffMinutes = Math.abs(signedDiffMinutes);
    const thresholdMinutes = isEarly
      ? START_EARLY_DEVIATION_MINUTES
      : START_LATE_DEVIATION_MINUTES;

    if (absDiffMinutes <= thresholdMinutes) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.START_TIME_DEVIATION];
    const direction = isEarly ? 'earlier' : 'later';
    const roundedMinutes = Math.round(absDiffMinutes);

    await this.upsertAlert({
      orgId: visit.orgId,
      alertType: AlertType.START_TIME_DEVIATION,
      title: cfg.defaultTitle,
      details: `Shift started ${roundedMinutes} minutes ${direction} than scheduled (threshold: ${thresholdMinutes} min).`,
      visitId: visit.id,
      dspId: visit.dspId,
      clientId: visit.clientId,
      priority: cfg.defaultPriority,
    });
  }

  async evaluateEndDeviationAlert(visit: Visit): Promise<void> {
    if (!visit.scheduledEndAt || !visit.endedAt) return;

    const signedDiffMinutes =
      (new Date(visit.endedAt).getTime() -
        new Date(visit.scheduledEndAt).getTime()) /
      60_000;
    const isEarly = signedDiffMinutes < 0;
    const absDiffMinutes = Math.abs(signedDiffMinutes);
    const thresholdMinutes = isEarly
      ? END_EARLY_DEVIATION_MINUTES
      : END_LATE_DEVIATION_MINUTES;

    if (absDiffMinutes <= thresholdMinutes) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.END_TIME_DEVIATION];
    const direction = isEarly ? 'earlier' : 'later';
    const roundedMinutes = Math.round(absDiffMinutes);

    await this.upsertAlert({
      orgId: visit.orgId,
      alertType: AlertType.END_TIME_DEVIATION,
      title: cfg.defaultTitle,
      details: `Shift ended ${roundedMinutes} minutes ${direction} than scheduled end (threshold: ${thresholdMinutes} min).`,
      visitId: visit.id,
      dspId: visit.dspId,
      clientId: visit.clientId,
      priority: cfg.defaultPriority,
    });
  }

  @Cron(CronExpression.EVERY_30_MINUTES)
  async evaluateMissingClockOutAlertsCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.MISSING_CLOCK_OUT_ALERTS,
      () => this.evaluateMissingClockOutAlerts(),
    );
  }

  async evaluateMissingClockOutAlerts(): Promise<void> {
    const now = Date.now();

    const staleVisits = await this.visitRepository.find({
      where: {
        endedAt: IsNull(),
        startedAt: Not(IsNull()),
        scheduledEndAt: Not(IsNull()),
      },
      relations: ['patient'],
    });

    for (const visit of staleVisits) {
      if (!visit.scheduledEndAt) continue;

      const scheduledEnd = new Date(visit.scheduledEndAt).getTime();
      const overdueMinutes = (now - scheduledEnd) / 60_000;

      if (overdueMinutes < MISSING_CLOCK_OUT_MINUTES) continue;

      const cfg = ALERT_TYPE_CONFIGS[AlertType.MISSING_CLOCK_OUT];
      await this.upsertAlert({
        orgId: visit.orgId,
        alertType: AlertType.MISSING_CLOCK_OUT,
        title: cfg.defaultTitle,
        details: `DSP has not clocked out — ${Math.round(overdueMinutes)} min past scheduled end time (threshold: ${MISSING_CLOCK_OUT_MINUTES} min).`,
        visitId: visit.id,
        dspId: visit.dspId,
        clientId: visit.clientId,
        priority: cfg.defaultPriority,
      });
    }
  }

  async createShiftDocumentationIncompleteAlerts(
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;
    const visitRepo = manager
      ? manager.getRepository(Visit)
      : this.visitRepository;

    const visit = await visitRepo.findOne({ where: { id: visitId } });
    if (!visit) return;

    const existing = await repo.findOne({
      where: {
        visitId,
        alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
      },
    });
    if (existing) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.SHIFT_DOCUMENTATION_INCOMPLETE];
    try {
      await repo.insert({
        orgId: visit.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
        title: cfg.defaultTitle,
        details: 'One or more required care plan items are unfinished.',
        visitId,
        dspId: visit.dspId,
        clientId: visit.clientId,
        assignedToId: visit.dspId,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
      });
    } catch (error) {
      // uq_action_items_alert_visit_type is status-agnostic; concurrent
      // creates (or a previously acknowledged row) must not crash the caller.
      if (this.isPgUniqueViolation(error)) return;
      throw error;
    }

    this.logger.log(
      `Created SHIFT_DOCUMENTATION_INCOMPLETE alert for visit ${visitId}`,
    );
  }

  async createShiftFormSubmissionAlert(visitId: string): Promise<void> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
      relations: ['dsp', 'patient'],
    });
    if (!visit?.isManualTimeEntry) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.SHIFT_FORM_SUBMISSION];
    const dspName = visit.dsp
      ? `${visit.dsp.firstName ?? ''} ${visit.dsp.lastName ?? ''}`.trim()
      : 'A DSP';
    const clientName = visit.patient
      ? `${visit.patient.firstName ?? ''} ${visit.patient.lastName ?? ''}`.trim()
      : 'the client';

    await this.upsertAlert({
      orgId: visit.orgId,
      alertType: AlertType.SHIFT_FORM_SUBMISSION,
      title: cfg.defaultTitle,
      details: `${dspName} submitted a shift form for ${clientName}. Review and approve the shift.`,
      visitId: visit.id,
      dspId: visit.dspId,
      clientId: visit.clientId,
      priority: cfg.defaultPriority,
      context: {
        actionType: 'APPROVE_REJECT_SHIFT',
        openShiftApproval: true,
      },
    });
  }

  async resolveShiftFormSubmissionAlerts(
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;

    const open = await repo.find({
      where: {
        visitId,
        alertType: AlertType.SHIFT_FORM_SUBMISSION,
        status: ActionItemStatus.PENDING,
      },
    });
    if (open.length === 0) return;

    await repo.update(
      { id: In(open.map((a) => a.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
      },
    );
  }

  async resolveShiftDocumentationIncompleteAlerts(
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;

    const open = await repo.find({
      where: {
        visitId,
        alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
        status: ActionItemStatus.PENDING,
      },
    });
    if (open.length === 0) return;

    await repo.update(
      { id: In(open.map((a) => a.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
      },
    );

    this.logger.log(
      `Resolved ${open.length} SHIFT_DOCUMENTATION_INCOMPLETE alert(s) for visit ${visitId}`,
    );
  }

  async createLongShiftClockOutAlert(visitId: string): Promise<void> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) return;
    if (visit.endedAt || visit.status !== SHIFT_STATUS.RUNNING) {
      // Cron or stale cleanup may still hit closed visits; clear leftover open alerts.
      await this.resolveLongShiftClockOutAlerts(visitId);
      return;
    }

    const existing = await this.actionItemRepository.findOne({
      where: {
        visitId,
        alertType: AlertType.LONG_SHIFT_CLOCK_OUT,
      },
    });
    if (existing) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.LONG_SHIFT_CLOCK_OUT];
    const elapsedHours = visit.startedAt
      ? Math.max(
          1,
          Math.floor(
            (Date.now() - new Date(visit.startedAt).getTime()) / 3_600_000,
          ),
        )
      : 17;
    try {
      await this.actionItemRepository.insert({
        orgId: visit.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.LONG_SHIFT_CLOCK_OUT,
        title: cfg.defaultTitle,
        details: `This shift has been running for over ${elapsedHours} hours. Please clock out.`,
        visitId,
        dspId: visit.dspId,
        clientId: visit.clientId,
        assignedToId: visit.dspId,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
      });
    } catch (error) {
      // Reminder cron re-fires every 15 minutes; uniqueness is one row per
      // visit, including after the Action Center alert was acknowledged.
      if (this.isPgUniqueViolation(error)) return;
      throw error;
    }

    this.logger.log(`Created LONG_SHIFT_CLOCK_OUT alert for visit ${visitId}`);
  }

  async createClockOutReminderAlert(
    visitId: string,
    reason: 'geofence' | 'hours' = 'hours',
  ): Promise<void> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
    });
    if (!visit) return;

    const existing = await this.actionItemRepository.findOne({
      where: {
        visitId,
        alertType: AlertType.CLOCK_OUT_REMINDER,
      },
    });
    if (existing) return;

    const cfg = ALERT_TYPE_CONFIGS[AlertType.CLOCK_OUT_REMINDER];
    const details =
      reason === 'geofence'
        ? 'You appear to have left the shift location. Did you forget to clock out?'
        : 'You have been clocked in for a long time. Did you forget to clock out?';

    try {
      await this.actionItemRepository.insert({
        orgId: visit.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.CLOCK_OUT_REMINDER,
        title: cfg.defaultTitle,
        details,
        visitId,
        dspId: visit.dspId,
        clientId: visit.clientId,
        assignedToId: visit.dspId,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
      });
    } catch (error) {
      if (this.isPgUniqueViolation(error)) return;
      throw error;
    }

    this.logger.log(`Created CLOCK_OUT_REMINDER alert for visit ${visitId}`);
  }

  async createMileageClaimAlert(visitId: string): Promise<void> {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId },
      relations: ['patient', 'dsp'],
    });
    if (!visit?.mileageAmount || Number(visit.mileageAmount) <= 0) {
      return;
    }

    const cfg = ALERT_TYPE_CONFIGS[AlertType.MILEAGE_CLAIM_SUBMITTED];
    const dspName = visit.dsp
      ? `${visit.dsp.firstName ?? ''} ${visit.dsp.lastName ?? ''}`.trim()
      : 'DSP';
    const clientName = visit.patient
      ? `${visit.patient.firstName ?? ''} ${visit.patient.lastName ?? ''}`.trim()
      : 'Client';
    const details = `${dspName} submitted ${visit.mileageAmount} miles for ${clientName}. Review and confirm.`;
    const context = {
      visitId: visit.id,
      mileageAmount: visit.mileageAmount,
      mileageDestinations: visit.mileageDestinations ?? undefined,
      mileageSupportedNeed: visit.mileageSupportedNeed ?? undefined,
      dspId: visit.dspId,
      clientId: visit.clientId,
    };

    // Reviewing mileage is admin work, so the item lives in the Tasks tab.
    // A partial unique index allows one row per task_key, so an amended claim
    // has to refresh the open row instead of inserting a new one.
    const existing = await this.actionItemRepository.findOne({
      where: {
        visitId,
        alertType: AlertType.MILEAGE_CLAIM_SUBMITTED,
      },
    });

    if (existing) {
      if (
        existing.status === ActionItemStatus.APPROVED ||
        existing.status === ActionItemStatus.REJECTED
      ) {
        return;
      }
      await this.actionItemRepository.update(existing.id, {
        type: ActionItemType.TASK,
        taskType: DSPTaskType.SHIFT,
        taskSource: TaskSource.SYSTEM,
        taskKey: buildMileageClaimTaskKey(visitId),
        details,
        context,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
      });
      await this.notifyActionCenterAlertCreated(
        visit.orgId,
        cfg.defaultTitle,
        existing.id,
      );
      return;
    }

    try {
      const insertResult = await this.actionItemRepository.insert({
        orgId: visit.orgId,
        type: ActionItemType.TASK,
        alertType: AlertType.MILEAGE_CLAIM_SUBMITTED,
        taskType: DSPTaskType.SHIFT,
        taskSource: TaskSource.SYSTEM,
        taskKey: buildMileageClaimTaskKey(visitId),
        title: cfg.defaultTitle,
        details,
        visitId,
        dspId: visit.dspId,
        clientId: visit.clientId,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
        context,
      });
      const actionItemId = insertResult.identifiers?.[0]?.id as
        | string
        | undefined;
      if (actionItemId) {
        await this.notifyActionCenterAlertCreated(
          visit.orgId,
          cfg.defaultTitle,
          actionItemId,
        );
      }
    } catch (error) {
      if (this.isPgUniqueViolation(error)) return;
      throw error;
    }

    this.logger.log(
      `Created MILEAGE_CLAIM_SUBMITTED alert for visit ${visitId}`,
    );
  }

  async resolveMileageClaimAlert(
    visitId: string,
    status: ActionItemStatus.APPROVED | ActionItemStatus.REJECTED,
    resolvedBy: string | null,
  ): Promise<void> {
    const open = await this.actionItemRepository.find({
      where: {
        visitId,
        alertType: AlertType.MILEAGE_CLAIM_SUBMITTED,
        status: In([ActionItemStatus.PENDING, ActionItemStatus.ACKNOWLEDGED]),
      },
    });

    if (!open.length) return;

    const now = new Date();
    for (const item of open) {
      await this.actionItemRepository.update(item.id, {
        status,
        verifiedBy: resolvedBy,
        verifiedAt: now,
        acknowledgedBy: resolvedBy,
        acknowledgedAt: now,
      });
    }
  }

  async resolveLongShiftClockOutAlerts(
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;

    const open = await repo.find({
      where: {
        visitId,
        alertType: AlertType.LONG_SHIFT_CLOCK_OUT,
        status: ActionItemStatus.PENDING,
      },
    });
    if (open.length === 0) return;

    await repo.update(
      { id: In(open.map((a) => a.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
      },
    );

    this.logger.log(
      `Resolved ${open.length} LONG_SHIFT_CLOCK_OUT alert(s) for visit ${visitId}`,
    );
  }

  async resolveClockOutReminderAlerts(
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;

    const open = await repo.find({
      where: {
        visitId,
        alertType: AlertType.CLOCK_OUT_REMINDER,
        status: ActionItemStatus.PENDING,
      },
    });
    if (open.length === 0) return;

    await repo.update(
      { id: In(open.map((a) => a.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
      },
    );

    this.logger.log(
      `Resolved ${open.length} CLOCK_OUT_REMINDER alert(s) for visit ${visitId}`,
    );
  }

  async hasOpenEscalationByDedupKey(
    orgId: string,
    dedupKey: string,
  ): Promise<boolean> {
    const count = await this.actionItemRepository
      .createQueryBuilder('ai')
      .where('ai.org_id = :orgId', { orgId })
      .andWhere('ai.status = :status', { status: ActionItemStatus.PENDING })
      .andWhere("ai.context->>'dedupKey' = :dedupKey", { dedupKey })
      .getCount();
    return count > 0;
  }

  async resolveIncompleteShiftEscalations(
    visitId: string,
    manager?: EntityManager,
    actorUserId?: string,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(ActionItem)
      : this.actionItemRepository;
    const dedupKey = buildIncompleteShiftEscalationDedupKey(visitId);

    const open = await repo.find({
      where: {
        visitId,
        status: ActionItemStatus.PENDING,
      },
    });

    const escalationItems = open.filter((item) => {
      const context = item.context ?? {};
      return (
        context.dedupKey === dedupKey ||
        context.escalationType === INCOMPLETE_SHIFT_ESCALATION_TYPE
      );
    });

    if (escalationItems.length === 0) return;

    await repo.update(
      { id: In(escalationItems.map((item) => item.id)) },
      {
        status: ActionItemStatus.ACKNOWLEDGED,
        acknowledgedAt: new Date(),
        acknowledgedBy: actorUserId ?? null,
      },
    );

    this.logger.log(
      `Resolved ${escalationItems.length} incomplete shift escalation(s) for visit ${visitId}`,
    );
  }

  async createShiftTimeOverlapAlert(
    visitId: string,
    orgId: string,
    dspId: string | null,
    clientId: string,
  ): Promise<void> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.SHIFT_TIME_OVERLAP];
    await this.upsertAlert({
      orgId,
      alertType: AlertType.SHIFT_TIME_OVERLAP,
      title: cfg.defaultTitle,
      details:
        'Shift has overlapping times with another shift for the same client (2-to-1 care limit exceeded).',
      visitId,
      dspId,
      clientId,
      priority: cfg.defaultPriority,
    });
  }

  /**
   * DSP-reported incident alert. Unlike `upsertAlert`, this always inserts a
   * new row — manual incident reports are uncapped per shift, so the usual
   * one-alert-per-(org, visit, alertType) dedup does not apply here (see the
   * partial unique index exclusion for MANUAL_INCIDENT_REPORTED in the
   * shift_incidents migration).
   */
  async createEmergencyButtonAlert(data: {
    orgId: string;
    visitId: string;
    dspId: string | null;
    clientId: string | null;
    title: string;
    details: string;
    context: Record<string, unknown>;
  }): Promise<ActionItem> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.EMERGENCY_BUTTON_ACTIVATED];
    const saved = await this.actionItemRepository.save(
      this.actionItemRepository.create({
        orgId: data.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.EMERGENCY_BUTTON_ACTIVATED,
        title: data.title,
        details: data.details,
        visitId: data.visitId,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: cfg.defaultPriority,
        context: data.context,
      }),
    );

    await this.notifyActionCenterAlertCreated(data.orgId, data.title, saved.id);

    return saved;
  }

  async createManualIncidentAlert(data: {
    orgId: string;
    visitId: string;
    dspId: string | null;
    clientId: string | null;
    title: string;
    details: string;
    context: Record<string, unknown>;
  }): Promise<ActionItem> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.MANUAL_INCIDENT_REPORTED];
    const saved = await this.actionItemRepository.save(
      this.actionItemRepository.create({
        orgId: data.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.MANUAL_INCIDENT_REPORTED,
        title: data.title,
        details: data.details,
        visitId: data.visitId,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: cfg.defaultPriority,
        context: data.context,
      }),
    );

    await this.notifyActionCenterAlertCreated(data.orgId, data.title, saved.id);

    return saved;
  }

  /**
   * DSP-reported new behavior during a shift. Always inserts a new row —
   * behavior reports are uncapped per shift (same as manual incidents).
   */
  async createNewBehaviorPresentedAlert(data: {
    orgId: string;
    visitId: string;
    dspId: string | null;
    clientId: string | null;
    title: string;
    details: string;
    context: Record<string, unknown>;
  }): Promise<ActionItem> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.NEW_BEHAVIOR_PRESENTED];
    const saved = await this.actionItemRepository.save(
      this.actionItemRepository.create({
        orgId: data.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.NEW_BEHAVIOR_PRESENTED,
        title: data.title,
        details: data.details,
        visitId: data.visitId,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: cfg.defaultPriority,
        context: data.context,
      }),
    );

    await this.notifyActionCenterAlertCreated(data.orgId, data.title, saved.id);

    return saved;
  }

  /**
   * Auto-flagged incident from org-configured keyword matches found in
   * shift notes/checklist text (Phase 7). Deduped one-per-(org, visit,
   * alertType) via the standard partial unique index/orIgnore path, same
   * as the other automatic alert types.
   */
  async createIncidentKeywordAlert(data: {
    orgId: string;
    visitId: string;
    dspId: string | null;
    clientId: string | null;
    title: string;
    details: string;
    context: Record<string, unknown>;
  }): Promise<void> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.INCIDENT_KEYWORD_DETECTED];
    await this.upsertAlert({
      orgId: data.orgId,
      alertType: AlertType.INCIDENT_KEYWORD_DETECTED,
      title: data.title,
      details: data.details,
      visitId: data.visitId,
      dspId: data.dspId,
      clientId: data.clientId,
      priority: cfg.defaultPriority,
      context: data.context,
    });
  }

  async createAlertIfNotExists(data: {
    orgId: string;
    alertType: AlertType;
    visitId: string;
    clientId: string | null;
    title: string;
    details: string;
    priority: ActionItemPriority;
    context?: Record<string, unknown> | null;
  }): Promise<void> {
    await this.upsertAlert({
      orgId: data.orgId,
      alertType: data.alertType,
      title: data.title,
      details: data.details,
      visitId: data.visitId,
      dspId: null,
      clientId: data.clientId,
      priority: data.priority,
      context: data.context,
    });
  }

  private isPgUniqueViolation(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const record = error as {
      code?: string;
      driverError?: { code?: string };
    };
    return record.code === '23505' || record.driverError?.code === '23505';
  }

  private async upsertAlert(data: {
    orgId: string;
    alertType: AlertType;
    title: string;
    details: string;
    visitId: string;
    dspId: string | null;
    clientId: string | null;
    priority: ActionItem['priority'];
    context?: Record<string, unknown> | null;
  }): Promise<string | null> {
    const result = await this.actionItemRepository
      .createQueryBuilder()
      .insert()
      .into(ActionItem)
      .values({
        orgId: data.orgId,
        alertType: data.alertType,
        title: data.title,
        details: data.details,
        visitId: data.visitId,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: data.priority,
        ...(data.context !== undefined
          ? {
              context: data.context as QueryDeepPartialEntity<Record<
                string,
                unknown
              > | null>,
            }
          : {}),
      })
      .orIgnore()
      .returning(['id'])
      .execute();

    const insertedRows = Array.isArray(result.raw) ? result.raw : [];
    const actionItemId =
      (result.identifiers?.[0]?.id as string | undefined) ??
      (insertedRows[0] as { id?: string } | undefined)?.id;
    if (!actionItemId) {
      return null;
    }

    await this.notifyActionCenterAlertCreated(
      data.orgId,
      data.title,
      actionItemId,
    );

    return actionItemId;
  }

  private async notifyActionCenterAlertCreated(
    orgId: string,
    title: string,
    actionItemId: string,
  ): Promise<void> {
    const adminUsers = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .leftJoin('role.permissions', 'permission')
      .where('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('user.deletedAt IS NULL')
      .andWhere(
        '(role.slug IN (:...roles) OR (permission.module = :module AND permission.canView = true))',
        {
          roles: [Roles.ADMIN, Roles.SUPERADMIN],
          module: RbacModule.ACTION_CENTER,
        },
      )
      .select(['user.id'])
      .distinct(true)
      .getMany();

    if (adminUsers.length === 0) {
      return;
    }

    const message = withActionCenterDeepLink(
      'A new Action Center alert is available for review.',
      actionItemId,
    );

    await this.notificationService.saveAndEmitBulkNotifications(
      adminUsers.map((user) => ({
        userId: user.id,
        event: NotificatinEvent.ACTION_CENTER_UPDATE,
        title,
        message,
        channel: actionCenterNotificationChannel(actionItemId),
        status: NotificationStatus.UNREAD,
      })),
    );
  }

  private resolveGeofenceRadiusKm(
    org: {
      geofenceTolerance?: number | string | null;
      geofenceToleranceUnit?: string | null;
    } | null,
    dspOverride?: {
      clockOutReminderDistanceValue?: number | string | null;
      clockOutReminderDistanceUnit?: string | null;
    } | null,
  ): number {
    return resolveEffectiveGeofenceRadiusKm(
      org,
      dspOverride,
      GEO_FENCE_RADIUS_KM,
    );
  }

  private haversineDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * Forward-geocode an address string to { lat, lon } using Nominatim (OSM).
   * Returns null if the address cannot be resolved.
   * On success, persists the coordinates back to the patient row so future
   * evaluations skip the network call.
   */
  private async geocodePatientAddress(
    patient: Patient,
  ): Promise<{ lat: number; lon: number } | null> {
    if (!patient.address) return null;
    try {
      const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams(
        {
          q: patient.address,
          format: 'json',
          limit: '1',
        },
      )}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'RiverGrand/1.0' },
      });
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) return null;

      const lat = parseFloat(String(data[0].lat));
      const lon = parseFloat(String(data[0].lon));
      if (isNaN(lat) || isNaN(lon)) return null;

      await this.patientRepository.update(patient.id, {
        patientLatitude: lat,
        patientLongitude: lon,
      });

      return { lat, lon };
    } catch (err) {
      this.logger.warn(`Geocoding failed for patient ${patient.id}: ${err}`);
      return null;
    }
  }

  // ── Task Lifecycle Methods ────────────────────────────────────────

  private async recordStatusHistory(
    actionItemId: string,
    fromStatus: string | null,
    toStatus: string,
    changedBy: string | null,
    reason?: string,
    metadata?: Record<string, unknown>,
  ) {
    const history = this.statusHistoryRepository.create({
      actionItemId,
      fromStatus,
      toStatus,
      changedBy,
      reason,
      metadata,
    });
    await this.statusHistoryRepository.save(history);
  }

  async startTask(id: string, caller: AuthTokenPayload): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Task not found');
    if (item.type !== ActionItemType.TASK)
      throw new BadRequestException('Not a task');

    // Only allow starting if OPEN or REOPENED
    if (
      ![ActionItemStatus.OPEN, ActionItemStatus.REOPENED].includes(item.status)
    ) {
      throw new BadRequestException(
        `Cannot start task in status ${item.status}`,
      );
    }

    const fromStatus = item.status;
    item.status = ActionItemStatus.IN_PROGRESS;
    const saved = await this.actionItemRepository.save(item);

    await this.recordStatusHistory(
      id,
      fromStatus,
      item.status,
      caller.id ?? null,
    );
    return saved;
  }

  async completeTask(
    id: string,
    dto: CompleteTaskDto,
    caller: AuthTokenPayload,
  ): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({
      where: { id },
      relations: ['workflow'],
    });
    if (!item) throw new NotFoundException('Task not found');
    if (item.type !== ActionItemType.TASK)
      throw new BadRequestException('Not a task');

    if (
      ![
        ActionItemStatus.OPEN,
        ActionItemStatus.IN_PROGRESS,
        ActionItemStatus.REOPENED,
      ].includes(item.status)
    ) {
      throw new BadRequestException(
        `Cannot complete task from status ${item.status}`,
      );
    }

    const fromStatus = item.status;

    // If it requires verification, it goes to DSP_COMPLETED (and we mark who did it).
    // If not, it goes straight to COMPLETED.
    item.status = item.requiresVerification
      ? ActionItemStatus.DSP_COMPLETED
      : ActionItemStatus.COMPLETED;
    item.completedBy = caller.id ?? null;
    item.completedAt = new Date();

    const saved = await this.actionItemRepository.save(item);

    await this.recordStatusHistory(
      id,
      fromStatus,
      item.status,
      caller.id ?? null,
      dto.notes,
    );

    // If fully completed (no verification), emit event so workflow can continue
    if (item.status === ActionItemStatus.COMPLETED) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          item.orgId,
          'TASK',
          'COMPLETED',
          item as unknown as Record<string, unknown>,
          { actorId: caller.id ?? null, previousState: { status: fromStatus } },
        ),
      );
    } else if (item.status === ActionItemStatus.DSP_COMPLETED) {
      // It's awaiting verification. We might want to notify the verifier.
      // E.g. emit a custom internal event or just let a workflow trigger catch it.
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          item.orgId,
          'TASK',
          'DSP_COMPLETED',
          item as unknown as Record<string, unknown>,
          { actorId: caller.id ?? null, previousState: { status: fromStatus } },
        ),
      );

      if (item.sendAutoNotifications) {
        const verifierId = item.verifierId || item.workflow?.createdBy;
        if (verifierId) {
          await this.notificationService.saveAndEmitBulkNotifications([
            {
              userId: verifierId,
              event: NotificatinEvent.TASK_LIFECYCLE,
              title: 'Task Awaiting Verification',
              message: withActionCenterDeepLink(
                `Task "${item.title || 'Workflow Task'}" requires your verification.`,
                item.id,
              ),
              channel: actionCenterNotificationChannel(item.id),
              status: NotificationStatus.UNREAD,
            },
          ]);
        }
      }
    }

    return saved;
  }

  async verifyTask(
    id: string,
    dto: VerifyTaskDto,
    caller: AuthTokenPayload,
  ): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Task not found');
    if (item.type !== ActionItemType.TASK)
      throw new BadRequestException('Not a task');
    if (!item.requiresVerification)
      throw new BadRequestException('Task does not require verification');

    // Support admins verifying tasks that are technically still IN_PROGRESS but they are force-verifying
    if (
      ![
        ActionItemStatus.DSP_COMPLETED,
        ActionItemStatus.PENDING_VERIFICATION,
      ].includes(item.status)
    ) {
      throw new BadRequestException(
        `Task is in ${item.status} and cannot be verified yet.`,
      );
    }

    // Role check: Only admins/super admins can verify for now, or if they are the explicit verifier.
    const isAdmin =
      caller.role === Roles.ADMIN || caller.role === Roles.SUPERADMIN;
    if (!isAdmin && item.verifierId !== caller.id) {
      throw new ForbiddenException(
        'You do not have permission to verify this task',
      );
    }

    const fromStatus = item.status;

    if (dto.decision === VerifyDecision.APPROVED) {
      item.status = ActionItemStatus.APPROVED;
      item.verifiedBy = caller.id ?? null;
      item.verifiedAt = new Date();
    } else {
      item.status = ActionItemStatus.REJECTED;
      item.rejectionReason = dto.rejectionReason || null;
      // Clear completions so it can be re-done
      item.completedBy = null;
      item.completedAt = null;
    }

    const saved = await this.actionItemRepository.save(item);

    await this.recordStatusHistory(
      id,
      fromStatus,
      item.status,
      caller.id ?? null,
      dto.decision === VerifyDecision.REJECTED
        ? dto.rejectionReason
        : dto.notes,
      { decision: dto.decision, notes: dto.notes },
    );

    // Emit event so workflows know it's approved or rejected
    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        item.orgId,
        'TASK',
        dto.decision === VerifyDecision.APPROVED ? 'APPROVED' : 'REJECTED',
        item as unknown as Record<string, unknown>,
        { actorId: caller.id ?? null, previousState: { status: fromStatus } },
      ),
    );

    if (item.sendAutoNotifications && item.assignedToId) {
      if (dto.decision === VerifyDecision.APPROVED) {
        await this.notificationService.saveAndEmitBulkNotifications([
          {
            userId: item.assignedToId,
            event: NotificatinEvent.TASK_LIFECYCLE,
            title: 'Task Approved',
            message: withActionCenterDeepLink(
              `Your task "${item.title || 'Workflow Task'}" was verified and approved.`,
              item.id,
            ),
            channel: actionCenterNotificationChannel(item.id),
            status: NotificationStatus.UNREAD,
          },
        ]);
      } else {
        await this.notificationService.saveAndEmitBulkNotifications([
          {
            userId: item.assignedToId,
            event: NotificatinEvent.TASK_LIFECYCLE,
            title: 'Task Rejected',
            message: withActionCenterDeepLink(
              `Your task "${item.title || 'Workflow Task'}" was rejected. Reason: ${dto.rejectionReason || 'No reason provided.'}`,
              item.id,
            ),
            channel: actionCenterNotificationChannel(item.id),
            status: NotificationStatus.UNREAD,
          },
        ]);
      }
    }

    return saved;
  }

  async reopenTask(id: string, caller: AuthTokenPayload): Promise<ActionItem> {
    const item = await this.actionItemRepository.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Task not found');
    if (
      item.status !== ActionItemStatus.REJECTED &&
      item.status !== ActionItemStatus.COMPLETED
    ) {
      throw new BadRequestException(
        `Can only reopen a REJECTED or COMPLETED task. Current: ${item.status}`,
      );
    }

    const fromStatus = item.status;
    item.status = ActionItemStatus.REOPENED;
    // reset tracking if we are completely reopening
    item.completedBy = null;
    item.completedAt = null;
    item.verifiedBy = null;
    item.verifiedAt = null;
    item.rejectionReason = null;

    const saved = await this.actionItemRepository.save(item);

    await this.recordStatusHistory(
      id,
      fromStatus,
      item.status,
      caller.id ?? null,
      'Task reopened',
    );

    if (item.sendAutoNotifications && item.assignedToId) {
      await this.notificationService.saveAndEmitBulkNotifications([
        {
          userId: item.assignedToId,
          event: NotificatinEvent.TASK_LIFECYCLE,
          title: 'Task Reopened',
          message: withActionCenterDeepLink(
            `Your task "${item.title || 'Workflow Task'}" was reopened by an Admin.`,
            item.id,
          ),
          channel: actionCenterNotificationChannel(item.id),
          status: NotificationStatus.UNREAD,
        },
      ]);
    }

    return saved;
  }

  async getStatusHistory(
    id: string,
    orgId: string,
  ): Promise<ActionItemStatusHistory[]> {
    // Ensure the task belongs to the org
    const item = await this.actionItemRepository.findOne({
      where: { id, orgId },
    });
    if (!item) throw new NotFoundException('Task not found');

    return this.statusHistoryRepository.find({
      where: { actionItemId: id },
      order: { createdAt: 'DESC' },
      relations: ['changedByUser'],
    });
  }

  async createClockoutTimeChangeTask(data: {
    orgId: string;
    visitId: string;
    dspId: string;
    clientId: string;
    adjustmentRequestId: string;
    currentEndedAt: Date | null;
    requestedEndedAt: Date;
    timeChangeReason: string;
    dspName: string;
    clientName: string;
  }): Promise<void> {
    const cfg = ALERT_TYPE_CONFIGS[AlertType.CLOCKOUT_TIME_CHANGE_REQUEST];
    const details = `${data.dspName} requested a clock-out time change for ${data.clientName}. Review and confirm.`;

    const context: Record<string, unknown> = {
      adjustmentRequestId: data.adjustmentRequestId,
      visitId: data.visitId,
      requestedEndedAt: data.requestedEndedAt.toISOString(),
      timeChangeReason: data.timeChangeReason,
      dspId: data.dspId,
      clientId: data.clientId,
    };
    if (data.currentEndedAt) {
      context.currentEndedAt = data.currentEndedAt.toISOString();
    }

    const existing = await this.actionItemRepository.findOne({
      where: {
        orgId: data.orgId,
        taskKey: buildClockoutTimeChangeTaskKey(data.adjustmentRequestId),
      },
    });

    if (existing) {
      if (
        existing.status === ActionItemStatus.APPROVED ||
        existing.status === ActionItemStatus.REJECTED
      ) {
        return;
      }
      await this.actionItemRepository.update(existing.id, {
        details,
        context: context as QueryDeepPartialEntity<Record<
          string,
          unknown
        > | null>,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
      });
      await this.notifyActionCenterAlertCreated(
        data.orgId,
        cfg.defaultTitle,
        existing.id,
      );
      return;
    }

    try {
      const insertResult = await this.actionItemRepository.insert({
        orgId: data.orgId,
        type: ActionItemType.TASK,
        alertType: AlertType.CLOCKOUT_TIME_CHANGE_REQUEST,
        taskType: DSPTaskType.SHIFT,
        taskSource: TaskSource.SYSTEM,
        taskKey: buildClockoutTimeChangeTaskKey(data.adjustmentRequestId),
        title: cfg.defaultTitle,
        details,
        visitId: data.visitId,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: cfg.defaultPriority,
        status: ActionItemStatus.PENDING,
        context: context as QueryDeepPartialEntity<Record<
          string,
          unknown
        > | null>,
      });
      const actionItemId = insertResult.identifiers?.[0]?.id as
        | string
        | undefined;
      if (actionItemId) {
        await this.notifyActionCenterAlertCreated(
          data.orgId,
          cfg.defaultTitle,
          actionItemId,
        );
      }
    } catch (error) {
      if (this.isPgUniqueViolation(error)) return;
      throw error;
    }

    this.logger.log(
      `Created CLOCKOUT_TIME_CHANGE_REQUEST task for visit ${data.visitId}`,
    );
  }

  async resolveClockoutTimeChangeTask(
    adjustmentRequestId: string,
    status: 'APPROVED' | 'REJECTED',
    resolvedBy: string,
  ): Promise<void> {
    const taskKey = buildClockoutTimeChangeTaskKey(adjustmentRequestId);
    const open = await this.actionItemRepository.find({
      where: {
        taskKey,
        alertType: AlertType.CLOCKOUT_TIME_CHANGE_REQUEST,
        status: In([ActionItemStatus.PENDING, ActionItemStatus.ACKNOWLEDGED]),
      },
    });

    if (!open.length) return;

    const now = new Date();
    const nextStatus =
      status === 'APPROVED'
        ? ActionItemStatus.APPROVED
        : ActionItemStatus.REJECTED;

    for (const item of open) {
      await this.actionItemRepository.update(item.id, {
        status: nextStatus,
        verifiedBy: resolvedBy,
        verifiedAt: now,
        acknowledgedBy: resolvedBy,
        acknowledgedAt: now,
      });
    }
  }
}
