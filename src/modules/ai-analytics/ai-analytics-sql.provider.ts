import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import { Roles, SHIFT_STATUS, UserStatus } from '@common/constants';
import {
  ActionItem,
  ActionItemStatus,
  ActionItemType,
  AlertType,
} from '@modules/action-item/entities/action-item.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import {
  SupportTicketPriority,
  SupportTicketSource,
  SupportTicketStatus,
} from '@modules/support-tickets/constants/support-ticket.constants';
import { User } from '@modules/user/entities/user.entity';
import {
  AiValidationStatus,
  DocumentationStatus,
  MileageReviewStatus,
  Visit,
} from '@modules/visit/entities/visit.entity';
import { UserCertificationLicense } from '@modules/user/entities/user-certification-license.entity';
import { DspAvailability } from '@modules/dsp-availability/entities/dsp-availability.entity';
import { DSP_AVAILABILITY_STATUS } from '@modules/dsp-availability/dsp-availability.types';
import {
  buildAnalyticsWindows,
  buildUpcomingDays,
  formatWindowRange,
  resolveAnalyticsWindow,
  resolveScheduleDay,
  windowDateLabel,
} from './utils/analytics-windows.util';
import { displayName, str } from './tools/phi';

const OPEN_ACTION_STATUSES = [
  ActionItemStatus.OPEN,
  ActionItemStatus.IN_PROGRESS,
  ActionItemStatus.PENDING,
  ActionItemStatus.ACKNOWLEDGED,
  ActionItemStatus.REOPENED,
  ActionItemStatus.PENDING_VERIFICATION,
];

const OPEN_TICKET_STATUSES = [
  SupportTicketStatus.OPEN,
  SupportTicketStatus.IN_PROGRESS,
  SupportTicketStatus.WAITING_ON_USER,
  SupportTicketStatus.REOPENED,
];

@Injectable()
export class AiAnalyticsSqlProvider {
  constructor(
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    @InjectRepository(SupportTicket)
    private readonly ticketRepository: Repository<SupportTicket>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(UserCertificationLicense)
    private readonly certificationRepository: Repository<UserCertificationLicense>,
    @InjectRepository(DspAvailability)
    private readonly availabilityRepository: Repository<DspAvailability>,
  ) {}

  async getVisitStatusCounts(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];

    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .select('visit.status', 'status')
      .addSelect('COUNT(visit.id)', 'count')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
      .groupBy('visit.status')
      .getRawMany<{ status: string; count: string }>();

    const counts = Object.fromEntries(
      rows.map((row) => [row.status, Number(row.count)]),
    );
    const totalCreated = Object.values(counts).reduce(
      (sum, count) => sum + count,
      0,
    );

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      start: start.toISOString(),
      end: end.toISOString(),
      total_created: totalCreated,
      counts,
      chart_data: rows.map((row) => ({
        label: row.status,
        value: Number(row.count),
      })),
    };
  }

  async getScheduledShiftsSummary(
    orgId: string,
    args: Record<string, unknown> = {},
  ) {
    const { start, end, isoDate, dateLabel } = resolveScheduleDay({
      date: str(args.date),
      relative: str(args.relative),
    });

    const excludedStatuses = [SHIFT_STATUS.CANCELLED, SHIFT_STATUS.DRAFT];

    const scheduleFilter = new Brackets((qb) => {
      qb.where('visit.scheduledStartAt BETWEEN :start AND :end', { start, end }).orWhere(
        '(visit.scheduledStartAt IS NULL AND visit.dateOfService = :dos)',
        { dos: isoDate },
      );
    });

    const baseWhere = (qb: ReturnType<Repository<Visit>['createQueryBuilder']>) =>
      qb
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.status NOT IN (:...excludedStatuses)', { excludedStatuses })
        .andWhere(scheduleFilter);

    const total = await baseWhere(this.visitRepository.createQueryBuilder('visit')).getCount();

    const statusRows = await baseWhere(this.visitRepository.createQueryBuilder('visit'))
      .select('visit.status', 'status')
      .addSelect('COUNT(visit.id)', 'count')
      .groupBy('visit.status')
      .getRawMany<{ status: string; count: string }>();

    const sampleRows = await baseWhere(
      this.visitRepository.createQueryBuilder('visit'),
    )
      .leftJoin('visit.patient', 'patient')
      .leftJoin('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.status',
        'visit.scheduledStartAt',
        'visit.scheduledEndAt',
        'visit.serviceType',
        'patient.firstName',
        'patient.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .orderBy('visit.scheduledStartAt', 'ASC')
      .take(15)
      .getMany();

    const byStatus = statusRows.map((row) => ({
      status: row.status,
      count: Number(row.count),
    }));

    return {
      date: isoDate,
      date_label: dateLabel,
      total_scheduled: total,
      by_status: byStatus,
      chart_data: byStatus.map((row) => ({
        label: row.status,
        value: row.count,
      })),
      items: sampleRows.map((row) => ({
        status: row.status,
        client_name: displayName(row.patient?.firstName, row.patient?.lastName),
        dsp_name: displayName(row.dsp?.firstName, row.dsp?.lastName),
        scheduled_start: row.scheduledStartAt,
        scheduled_end: row.scheduledEndAt ?? null,
        service_type: row.serviceType ?? null,
      })),
    };
  }

  async getRunningShiftsSummary(orgId: string) {
    const running = await this.visitRepository.count({
      where: {
        orgId,
        status: SHIFT_STATUS.RUNNING,
        draft: false,
      },
    });

    const pendingClockIn = await this.visitRepository.count({
      where: {
        orgId,
        status: SHIFT_STATUS.PENDING_CLOCKIN,
        draft: false,
      },
    });

    return { running, pending_clock_in: pendingClockIn };
  }

  async getDocumentationBacklog(orgId: string) {
    const incomplete = await this.visitRepository.count({
      where: {
        orgId,
        documentationStatus: DocumentationStatus.INCOMPLETE,
        draft: false,
      },
    });

    const inReview = await this.visitRepository.count({
      where: {
        orgId,
        status: SHIFT_STATUS.IN_REVIEW,
        draft: false,
      },
    });

    return { incomplete_documentation: incomplete, in_review: inReview };
  }

  async getActionCenterSummary(orgId: string) {
    const [openTotal, alerts, tasks, byStatus] = await Promise.all([
      this.actionItemRepository.count({
        where: { orgId, status: In(OPEN_ACTION_STATUSES) },
      }),
      this.actionItemRepository.count({
        where: {
          orgId,
          type: ActionItemType.ALERT,
          status: In(OPEN_ACTION_STATUSES),
        },
      }),
      this.actionItemRepository.count({
        where: {
          orgId,
          type: ActionItemType.TASK,
          status: In(OPEN_ACTION_STATUSES),
        },
      }),
      this.actionItemRepository
        .createQueryBuilder('item')
        .select('item.status', 'status')
        .addSelect('COUNT(item.id)', 'count')
        .where('item.orgId = :orgId', { orgId })
        .andWhere('item.status IN (:...statuses)', {
          statuses: OPEN_ACTION_STATUSES,
        })
        .groupBy('item.status')
        .getRawMany<{ status: string; count: string }>(),
    ]);

    return {
      open_total: openTotal,
      open_alerts: alerts,
      open_tasks: tasks,
      by_status: byStatus.map((row) => ({
        status: row.status,
        count: Number(row.count),
      })),
      chart_data: byStatus.map((row) => ({
        label: row.status,
        value: Number(row.count),
      })),
    };
  }

  async getSupportTicketSummary(orgId: string) {
    const openWhere = (qb: ReturnType<Repository<SupportTicket>['createQueryBuilder']>) =>
      qb
        .where('ticket.orgId = :orgId', { orgId })
        .andWhere('ticket.deletedAt IS NULL')
        .andWhere('ticket.status IN (:...statuses)', {
          statuses: OPEN_TICKET_STATUSES,
        });

    const groupCounts = async (column: string, alias: string) =>
      openWhere(this.ticketRepository.createQueryBuilder('ticket'))
        .select(`ticket.${column}`, alias)
        .addSelect('COUNT(ticket.id)', 'count')
        .groupBy(`ticket.${column}`)
        .orderBy('COUNT(ticket.id)', 'DESC')
        .getRawMany<Record<string, string>>();

    const [
      openTotal,
      criticalOpen,
      highOpen,
      unassigned,
      byStatus,
      byCategory,
      byPriority,
      bySource,
      recentOpen,
    ] = await Promise.all([
      openWhere(this.ticketRepository.createQueryBuilder('ticket')).getCount(),
      openWhere(this.ticketRepository.createQueryBuilder('ticket'))
        .andWhere('ticket.priority = :priority', {
          priority: SupportTicketPriority.CRITICAL,
        })
        .getCount(),
      openWhere(this.ticketRepository.createQueryBuilder('ticket'))
        .andWhere('ticket.priority = :priority', {
          priority: SupportTicketPriority.HIGH,
        })
        .getCount(),
      openWhere(this.ticketRepository.createQueryBuilder('ticket'))
        .andWhere('ticket.assignedToUserId IS NULL')
        .andWhere('ticket.assignedToGroupId IS NULL')
        .getCount(),
      groupCounts('status', 'status'),
      groupCounts('issueCategory', 'category'),
      groupCounts('priority', 'priority'),
      groupCounts('source', 'source'),
      openWhere(this.ticketRepository.createQueryBuilder('ticket'))
        .select([
          'ticket.id',
          'ticket.ticketNumber',
          'ticket.subject',
          'ticket.status',
          'ticket.priority',
          'ticket.issueCategory',
          'ticket.source',
        ])
        .orderBy('ticket.createdAt', 'DESC')
        .take(8)
        .getMany(),
    ]);

    const toChart = (
      rows: Array<Record<string, string>>,
      labelKey: string,
    ) =>
      rows
        .filter((row) => row[labelKey])
        .map((row) => ({
          label: row[labelKey],
          value: Number(row.count),
        }));

    const sourceRows = bySource.map((row) => ({
      source: row.source,
      count: Number(row.count),
    }));
    const fromChat =
      sourceRows.find(
        (row) => row.source === SupportTicketSource.HELP_CHAT_ESCALATION,
      )?.count ?? 0;
    const fromManual =
      sourceRows.find((row) => row.source === SupportTicketSource.MANUAL)
        ?.count ?? 0;

    return {
      open_total: openTotal,
      critical_open: criticalOpen,
      high_open: highOpen,
      unassigned,
      from_help_chat: fromChat,
      from_manual: fromManual,
      by_status: byStatus.map((row) => ({
        status: row.status,
        count: Number(row.count),
      })),
      by_category: byCategory.map((row) => ({
        category: row.category || 'Uncategorized',
        count: Number(row.count),
      })),
      by_priority: byPriority.map((row) => ({
        priority: row.priority,
        count: Number(row.count),
      })),
      by_source: sourceRows,
      chart_data: toChart(byStatus, 'status'),
      category_chart: toChart(
        byCategory.map((row) => ({
          ...row,
          category: row.category || 'Uncategorized',
        })),
        'category',
      ),
      source_chart: toChart(
        bySource.map((row) => ({
          ...row,
          source:
            row.source === SupportTicketSource.HELP_CHAT_ESCALATION
              ? 'Help chat'
              : row.source === SupportTicketSource.MANUAL
                ? 'Manual'
                : row.source === SupportTicketSource.ACCOUNT_DELETION
                  ? 'Account deletion'
                  : row.source || 'Other',
        })),
        'source',
      ),
      items: recentOpen.map((row) => ({
        ticket_id: row.id,
        ticket: row.ticketNumber,
        subject: row.subject,
        status: row.status,
        priority: row.priority,
        category: row.issueCategory || 'Uncategorized',
        source:
          row.source === SupportTicketSource.HELP_CHAT_ESCALATION
            ? 'Help chat'
            : row.source === SupportTicketSource.ACCOUNT_DELETION
              ? 'Account deletion'
              : 'Manual',
      })),
    };
  }

  async getWorkforceJoins(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];

    const [newDsps, newClients] = await Promise.all([
      this.userRepository
        .createQueryBuilder('user')
        .innerJoin('user.role', 'role')
        .innerJoin('user.userOrgs', 'userOrg')
        .where('userOrg.orgId = :orgId', { orgId })
        .andWhere('role.slug = :slug', { slug: Roles.DSP })
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('user.createdAt BETWEEN :start AND :end', { start, end })
        .getCount(),
      this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.orgId = :orgId', { orgId })
        .andWhere('patient.deletedAt IS NULL')
        .andWhere('patient.createdAt BETWEEN :start AND :end', { start, end })
        .getCount(),
    ]);

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      new_dsps: newDsps,
      new_clients: newClients,
    };
  }

  async getDocumentationRisk(orgId: string, limitArg?: unknown) {
    const limit = Math.min(Math.max(Number(limitArg) || 15, 1), 50);
    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);

    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoin('visit.patient', 'patient')
      .leftJoin('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.status',
        'visit.documentationStatus',
        'visit.startedAt',
        'visit.endedAt',
        'patient.firstName',
        'patient.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere('visit.documentationStatus = :docStatus', {
        docStatus: DocumentationStatus.INCOMPLETE,
      })
      .andWhere(
        '(visit.status = :running OR visit.status = :inReview OR visit.endedAt >= :cutoff)',
        {
          running: SHIFT_STATUS.RUNNING,
          inReview: SHIFT_STATUS.IN_REVIEW,
          cutoff,
        },
      )
      .orderBy('visit.startedAt', 'DESC')
      .take(limit)
      .getMany();

    return {
      at_risk_count: rows.length,
      risk_level: rows.length >= 10 ? 'High' : rows.length >= 3 ? 'Medium' : 'Low',
      items: rows.map((row) => ({
        visit_id: row.id,
        status: row.status,
        client_name: `${row.patient?.firstName ?? ''} ${row.patient?.lastName ?? ''}`.trim(),
        dsp_name: `${row.dsp?.firstName ?? ''} ${row.dsp?.lastName ?? ''}`.trim(),
        started_at: row.startedAt,
        ended_at: row.endedAt ?? null,
      })),
    };
  }

  async getPendingHoursTrend(orgId: string) {
    const weeks: Array<{ label: string; pending_shifts: number }> = [];
    const now = new Date();

    for (let i = 3; i >= 0; i -= 1) {
      const end = new Date(now);
      end.setDate(end.getDate() - i * 7);
      const start = new Date(end);
      start.setDate(start.getDate() - 6);

      const count = await this.visitRepository
        .createQueryBuilder('visit')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.activatedAt IS NOT NULL')
        .andWhere('visit.startedAt BETWEEN :start AND :end', { start, end })
        .getCount();

      weeks.push({
        label: `W-${i === 0 ? 'current' : i}`,
        pending_shifts: count,
      });
    }

    const values = weeks.map((w) => w.pending_shifts);
    const trend =
      values.length >= 2 && values[values.length - 1] > values[0]
        ? 'rising'
        : values.length >= 2 && values[values.length - 1] < values[0]
          ? 'falling'
          : 'stable';

    return {
      trend,
      chart_data: weeks.map((w) => ({ label: w.label, value: w.pending_shifts })),
      weeks,
    };
  }

  async getAiIncidentRisk(orgId: string) {
    const [openIncidents, staleIncidents] = await Promise.all([
      this.actionItemRepository.count({
        where: {
          orgId,
          type: ActionItemType.ALERT,
          alertType: AlertType.AI_INCIDENT_DETECTED,
          status: In(OPEN_ACTION_STATUSES),
        },
      }),
      this.actionItemRepository
        .createQueryBuilder('item')
        .where('item.orgId = :orgId', { orgId })
        .andWhere('item.alertType = :alertType', {
          alertType: AlertType.AI_INCIDENT_DETECTED,
        })
        .andWhere('item.status IN (:...statuses)', {
          statuses: OPEN_ACTION_STATUSES,
        })
        .andWhere('item.createdAt < :staleCutoff', {
          staleCutoff: new Date(Date.now() - 48 * 60 * 60 * 1000),
        })
        .getCount(),
    ]);

    let riskLevel: 'Low' | 'Medium' | 'High' | 'Critical' = 'Low';
    if (openIncidents >= 5 || staleIncidents >= 3) riskLevel = 'Critical';
    else if (openIncidents >= 3 || staleIncidents >= 1) riskLevel = 'High';
    else if (openIncidents >= 1) riskLevel = 'Medium';

    return {
      open_ai_incidents: openIncidents,
      stale_incidents_48h: staleIncidents,
      risk_level: riskLevel,
    };
  }

  async getAlertTypeBreakdown(orgId: string) {
    const rows = await this.actionItemRepository
      .createQueryBuilder('item')
      .select('item.alertType', 'alert_type')
      .addSelect('COUNT(item.id)', 'count')
      .where('item.orgId = :orgId', { orgId })
      .andWhere('item.type = :type', { type: ActionItemType.ALERT })
      .andWhere('item.status IN (:...statuses)', {
        statuses: OPEN_ACTION_STATUSES,
      })
      .andWhere('item.alertType IS NOT NULL')
      .groupBy('item.alertType')
      .orderBy('COUNT(item.id)', 'DESC')
      .getRawMany<{ alert_type: string; count: string }>();

    const byType = rows.map((row) => ({
      alert_type: row.alert_type,
      count: Number(row.count),
    }));

    return {
      open_alerts: byType.reduce((sum, row) => sum + row.count, 0),
      by_type: byType,
      chart_data: byType.map((row) => ({
        label: row.alert_type,
        value: row.count,
      })),
      top_alert: byType[0]?.alert_type ?? null,
    };
  }

  async getBillingPipelineCounts(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];
    const pipelineStatuses = [
      SHIFT_STATUS.IN_REVIEW,
      SHIFT_STATUS.COMPLETED,
      SHIFT_STATUS.APPROVED,
      SHIFT_STATUS.REJECTED,
    ];

    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .select('visit.status', 'status')
      .addSelect('COUNT(visit.id)', 'count')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere('visit.status IN (:...statuses)', { statuses: pipelineStatuses })
      .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
      .groupBy('visit.status')
      .getRawMany<{ status: string; count: string }>();

    const counts = Object.fromEntries(
      pipelineStatuses.map((status) => [status, 0]),
    ) as Record<string, number>;
    for (const row of rows) {
      counts[row.status] = Number(row.count);
    }

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      in_review: counts[SHIFT_STATUS.IN_REVIEW],
      completed_unapproved: counts[SHIFT_STATUS.COMPLETED],
      approved: counts[SHIFT_STATUS.APPROVED],
      rejected: counts[SHIFT_STATUS.REJECTED],
      ready_to_bill: counts[SHIFT_STATUS.APPROVED],
      stuck_before_billing:
        counts[SHIFT_STATUS.IN_REVIEW] + counts[SHIFT_STATUS.COMPLETED],
      chart_data: Object.entries(counts).map(([label, value]) => ({
        label,
        value,
      })),
    };
  }

  async getMileageReviewBacklog(orgId: string) {
    const pending = await this.visitRepository.count({
      where: {
        orgId,
        mileageReviewStatus: MileageReviewStatus.PENDING,
        draft: false,
      },
    });

    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.status',
        'visit.mileageAmount',
        'visit.scheduledStartAt',
        'patient.firstName',
        'patient.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere('visit.mileageReviewStatus = :status', {
        status: MileageReviewStatus.PENDING,
      })
      .orderBy('visit.scheduledStartAt', 'DESC')
      .take(10)
      .getMany();

    return {
      pending_reviews: pending,
      items: rows.map((row) => ({
        status: row.status,
        client_name: displayName(row.patient?.firstName, row.patient?.lastName),
        dsp_name: displayName(row.dsp?.firstName, row.dsp?.lastName),
        mileage_amount: row.mileageAmount ?? null,
      })),
    };
  }

  async getCertificationExpirySummary(orgId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const in30 = new Date(today);
    in30.setDate(in30.getDate() + 30);
    const in60 = new Date(today);
    in60.setDate(in60.getDate() + 60);

    const toDate = (value: Date) => value.toISOString().slice(0, 10);

    const [expired, expiring30, expiring60] = await Promise.all([
      this.certificationRepository
        .createQueryBuilder('cert')
        .where('cert.orgId = :orgId', { orgId })
        .andWhere('cert.deletedAt IS NULL')
        .andWhere('cert.expirationDate < :today', { today: toDate(today) })
        .getCount(),
      this.certificationRepository
        .createQueryBuilder('cert')
        .where('cert.orgId = :orgId', { orgId })
        .andWhere('cert.deletedAt IS NULL')
        .andWhere('cert.expirationDate BETWEEN :today AND :in30', {
          today: toDate(today),
          in30: toDate(in30),
        })
        .getCount(),
      this.certificationRepository
        .createQueryBuilder('cert')
        .where('cert.orgId = :orgId', { orgId })
        .andWhere('cert.deletedAt IS NULL')
        .andWhere('cert.expirationDate BETWEEN :today AND :in60', {
          today: toDate(today),
          in60: toDate(in60),
        })
        .getCount(),
    ]);

    const soonRows = await this.certificationRepository
      .createQueryBuilder('cert')
      .leftJoinAndSelect('cert.dspUser', 'dsp')
      .select([
        'cert.id',
        'cert.description',
        'cert.expirationDate',
        'dsp.id',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('cert.orgId = :orgId', { orgId })
      .andWhere('cert.deletedAt IS NULL')
      .andWhere('cert.expirationDate <= :in60', { in60: toDate(in60) })
      .orderBy('cert.expirationDate', 'ASC')
      .take(10)
      .getMany();

    return {
      expired,
      expiring_30_days: expiring30,
      expiring_60_days: expiring60,
      items: soonRows.map((row) => ({
        dsp_name: displayName(row.dspUser?.firstName, row.dspUser?.lastName),
        description: row.description,
        expiration_date: row.expirationDate,
      })),
    };
  }

  async getDspAvailabilityCoverage(orgId: string) {
    const [totalDsps, configured] = await Promise.all([
      this.userRepository
        .createQueryBuilder('user')
        .innerJoin('user.role', 'role')
        .innerJoin('user.userOrgs', 'userOrg')
        .where('userOrg.orgId = :orgId', { orgId })
        .andWhere('role.slug = :slug', { slug: Roles.DSP })
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .getCount(),
      this.availabilityRepository
        .createQueryBuilder('availability')
        .where('availability.orgId = :orgId', { orgId })
        .andWhere('availability.status = :status', {
          status: DSP_AVAILABILITY_STATUS.ACTIVE,
        })
        .select('COUNT(DISTINCT availability.dspId)', 'count')
        .getRawOne<{ count: string }>(),
    ]);

    const configuredCount = Number(configured?.count ?? 0);
    const missing = Math.max(totalDsps - configuredCount, 0);

    return {
      total_active_dsps: totalDsps,
      availability_configured: configuredCount,
      missing_availability: missing,
    };
  }

  async getShiftExceptionsSummary(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];
    const statuses = [
      SHIFT_STATUS.CANCELLED,
      SHIFT_STATUS.REJECTED,
      SHIFT_STATUS.IN_REVIEW,
    ];

    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .select('visit.status', 'status')
      .addSelect('COUNT(visit.id)', 'count')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status IN (:...statuses)', { statuses })
      .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
      .groupBy('visit.status')
      .getRawMany<{ status: string; count: string }>();

    const counts = Object.fromEntries(
      rows.map((row) => [row.status, Number(row.count)]),
    );

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      cancelled: counts[SHIFT_STATUS.CANCELLED] ?? 0,
      rejected: counts[SHIFT_STATUS.REJECTED] ?? 0,
      in_review: counts[SHIFT_STATUS.IN_REVIEW] ?? 0,
      chart_data: rows.map((row) => ({
        label: row.status,
        value: Number(row.count),
      })),
    };
  }

  async getAiValidationFailures(orgId: string) {
    const failedStatuses = [
      AiValidationStatus.FAILED,
      AiValidationStatus.ERROR,
    ];

    const [failed, incidents] = await Promise.all([
      this.visitRepository
        .createQueryBuilder('visit')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.aiValidationStatus IN (:...statuses)', {
          statuses: failedStatuses,
        })
        .getCount(),
      this.visitRepository.count({
        where: { orgId, aiIncidentDetected: true, draft: false },
      }),
    ]);

    const sample = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.status',
        'visit.aiValidationStatus',
        'visit.aiIncidentDetected',
        'patient.firstName',
        'patient.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere(
        '(visit.aiValidationStatus IN (:...statuses) OR visit.aiIncidentDetected = true)',
        { statuses: failedStatuses },
      )
      .orderBy('visit.updatedAt', 'DESC')
      .take(10)
      .getMany();

    return {
      failed_validations: failed,
      incident_flagged: incidents,
      items: sample.map((row) => ({
        status: row.status,
        validation_status: row.aiValidationStatus,
        incident_detected: row.aiIncidentDetected,
        client_name: displayName(row.patient?.firstName, row.patient?.lastName),
        dsp_name: displayName(row.dsp?.firstName, row.dsp?.lastName),
      })),
    };
  }

  async getUnfinishedShiftsSummary(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];
    const now = new Date();
    const overdueStatuses = [SHIFT_STATUS.SCHEDULED, SHIFT_STATUS.PENDING_CLOCKIN];

    const [overdue, cancelled, rejected, incompleteEnded, sample] =
      await Promise.all([
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.status IN (:...overdueStatuses)', { overdueStatuses })
          .andWhere(
            '(visit.scheduledStartAt < :now OR (visit.scheduledStartAt IS NULL AND visit.dateOfService < :today))',
            { now, today: now.toISOString().slice(0, 10) },
          )
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.status = :status', { status: SHIFT_STATUS.CANCELLED })
          .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.status = :status', { status: SHIFT_STATUS.REJECTED })
          .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.documentationStatus = :docStatus', {
            docStatus: DocumentationStatus.INCOMPLETE,
          })
          .andWhere('visit.status IN (:...doneStatuses)', {
            doneStatuses: [SHIFT_STATUS.COMPLETED, SHIFT_STATUS.IN_REVIEW],
          })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .leftJoin('visit.patient', 'patient')
          .leftJoin('visit.dsp', 'dsp')
          .select([
            'visit.id',
            'visit.status',
            'visit.scheduledStartAt',
            'visit.documentationStatus',
            'patient.firstName',
            'patient.lastName',
            'dsp.firstName',
            'dsp.lastName',
          ])
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.status IN (:...overdueStatuses)', { overdueStatuses })
          .andWhere(
            '(visit.scheduledStartAt < :now OR (visit.scheduledStartAt IS NULL AND visit.dateOfService < :today))',
            { now, today: now.toISOString().slice(0, 10) },
          )
          .orderBy('visit.scheduledStartAt', 'ASC')
          .take(12)
          .getMany(),
      ]);

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      overdue_not_started: overdue,
      cancelled,
      rejected,
      completed_incomplete_docs: incompleteEnded,
      note: 'There is no MISSED status. Overdue means scheduled/pending clock-in after the start time.',
      items: sample.map((row) => ({
        status: row.status,
        documentation: row.documentationStatus,
        client: displayName(row.patient?.firstName, row.patient?.lastName),
        dsp: displayName(row.dsp?.firstName, row.dsp?.lastName),
        scheduled_start: row.scheduledStartAt,
      })),
    };
  }

  async getIncompleteShiftRankings(orgId: string) {
    const [byDsp, byClient] = await Promise.all([
      this.visitRepository
        .createQueryBuilder('visit')
        .leftJoin('visit.dsp', 'dsp')
        .select('visit.dspId', 'dsp_id')
        .addSelect('dsp.firstName', 'first_name')
        .addSelect('dsp.lastName', 'last_name')
        .addSelect('COUNT(visit.id)', 'incomplete')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.documentationStatus = :docStatus', {
          docStatus: DocumentationStatus.INCOMPLETE,
        })
        .groupBy('visit.dspId')
        .addGroupBy('dsp.firstName')
        .addGroupBy('dsp.lastName')
        .orderBy('incomplete', 'DESC')
        .take(10)
        .getRawMany<{
          dsp_id: string;
          first_name: string;
          last_name: string;
          incomplete: string;
        }>(),
      this.visitRepository
        .createQueryBuilder('visit')
        .leftJoin('visit.patient', 'patient')
        .select('visit.clientId', 'client_id')
        .addSelect('patient.firstName', 'first_name')
        .addSelect('patient.lastName', 'last_name')
        .addSelect('COUNT(visit.id)', 'incomplete')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.documentationStatus = :docStatus', {
          docStatus: DocumentationStatus.INCOMPLETE,
        })
        .groupBy('visit.clientId')
        .addGroupBy('patient.firstName')
        .addGroupBy('patient.lastName')
        .orderBy('incomplete', 'DESC')
        .take(10)
        .getRawMany<{
          client_id: string;
          first_name: string;
          last_name: string;
          incomplete: string;
        }>(),
    ]);

    return {
      dsp_rankings: byDsp.map((row) => ({
        dsp: displayName(row.first_name, row.last_name),
        incomplete: Number(row.incomplete),
      })),
      client_rankings: byClient.map((row) => ({
        client: displayName(row.first_name, row.last_name),
        incomplete: Number(row.incomplete),
      })),
      chart_data: byDsp.slice(0, 6).map((row) => ({
        label: displayName(row.first_name, row.last_name) || 'Unknown DSP',
        value: Number(row.incomplete),
      })),
    };
  }

  async getClientAttentionSummary(orgId: string) {
    const [docRows, alertRows, ticketRows] = await Promise.all([
      this.visitRepository
        .createQueryBuilder('visit')
        .leftJoin('visit.patient', 'patient')
        .select('visit.clientId', 'client_id')
        .addSelect('patient.firstName', 'first_name')
        .addSelect('patient.lastName', 'last_name')
        .addSelect('COUNT(visit.id)', 'incomplete')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.documentationStatus = :docStatus', {
          docStatus: DocumentationStatus.INCOMPLETE,
        })
        .groupBy('visit.clientId')
        .addGroupBy('patient.firstName')
        .addGroupBy('patient.lastName')
        .getRawMany<{
          client_id: string;
          first_name: string;
          last_name: string;
          incomplete: string;
        }>(),
      this.actionItemRepository
        .createQueryBuilder('item')
        .leftJoin('item.client', 'client')
        .select('item.clientId', 'client_id')
        .addSelect('client.firstName', 'first_name')
        .addSelect('client.lastName', 'last_name')
        .addSelect('COUNT(item.id)', 'alerts')
        .where('item.orgId = :orgId', { orgId })
        .andWhere('item.clientId IS NOT NULL')
        .andWhere('item.status IN (:...statuses)', { statuses: OPEN_ACTION_STATUSES })
        .groupBy('item.clientId')
        .addGroupBy('client.firstName')
        .addGroupBy('client.lastName')
        .getRawMany<{
          client_id: string;
          first_name: string;
          last_name: string;
          alerts: string;
        }>(),
      this.ticketRepository
        .createQueryBuilder('ticket')
        .leftJoin('ticket.patient', 'patient')
        .select('ticket.patientId', 'client_id')
        .addSelect('patient.firstName', 'first_name')
        .addSelect('patient.lastName', 'last_name')
        .addSelect('COUNT(ticket.id)', 'tickets')
        .where('ticket.orgId = :orgId', { orgId })
        .andWhere('ticket.deletedAt IS NULL')
        .andWhere('ticket.patientId IS NOT NULL')
        .andWhere('ticket.status IN (:...statuses)', { statuses: OPEN_TICKET_STATUSES })
        .groupBy('ticket.patientId')
        .addGroupBy('patient.firstName')
        .addGroupBy('patient.lastName')
        .getRawMany<{
          client_id: string;
          first_name: string;
          last_name: string;
          tickets: string;
        }>(),
    ]);

    const merged = new Map<
      string,
      { client: string; incomplete: number; alerts: number; tickets: number }
    >();
    const upsert = (
      row: { client_id: string; first_name: string; last_name: string },
      field: 'incomplete' | 'alerts' | 'tickets',
      value: number,
    ) => {
      if (!row.client_id) return;
      const current = merged.get(row.client_id) || {
        client: displayName(row.first_name, row.last_name),
        incomplete: 0,
        alerts: 0,
        tickets: 0,
      };
      current[field] = value;
      merged.set(row.client_id, current);
    };
    for (const row of docRows) upsert(row, 'incomplete', Number(row.incomplete));
    for (const row of alertRows) upsert(row, 'alerts', Number(row.alerts));
    for (const row of ticketRows) upsert(row, 'tickets', Number(row.tickets));

    const items = [...merged.values()]
      .map((row) => ({
        ...row,
        attention_score: row.incomplete + row.alerts + row.tickets,
      }))
      .filter((row) => row.attention_score > 0)
      .sort((a, b) => b.attention_score - a.attention_score)
      .slice(0, 12);

    return {
      clients_needing_attention: items.length,
      items,
      note: 'Attention score = incomplete docs + open Action Center alerts + open tickets linked to the client.',
    };
  }

  async getClientLinkedIssues(orgId: string) {
    const tickets = await this.ticketRepository
      .createQueryBuilder('ticket')
      .leftJoin('ticket.patient', 'patient')
      .select([
        'ticket.id',
        'ticket.ticketNumber',
        'ticket.subject',
        'ticket.status',
        'ticket.priority',
        'ticket.source',
        'ticket.createdAt',
        'patient.firstName',
        'patient.lastName',
      ])
      .where('ticket.orgId = :orgId', { orgId })
      .andWhere('ticket.deletedAt IS NULL')
      .andWhere('ticket.patientId IS NOT NULL')
      .andWhere('ticket.status IN (:...statuses)', { statuses: OPEN_TICKET_STATUSES })
      .orderBy('ticket.createdAt', 'DESC')
      .take(12)
      .getMany();

    return {
      linked_open_tickets: tickets.length,
      items: tickets.map((row) => ({
        ticket: row.ticketNumber,
        ticket_id: row.id,
        client: displayName(row.patient?.firstName, row.patient?.lastName),
        subject: row.subject,
        status: row.status,
        priority: row.priority,
        source: row.source,
      })),
      note: 'These are support tickets linked to a client record, not a family complaint portal.',
    };
  }

  async getRecurringProblems(orgId: string, windowArg?: string) {
    const windowKey = resolveAnalyticsWindow(windowArg);
    const { start, end } = buildAnalyticsWindows()[windowKey];

    const [dspDocs, clientAlerts] = await Promise.all([
      this.visitRepository
        .createQueryBuilder('visit')
        .leftJoin('visit.dsp', 'dsp')
        .select('visit.dspId', 'entity_id')
        .addSelect('dsp.firstName', 'first_name')
        .addSelect('dsp.lastName', 'last_name')
        .addSelect('COUNT(visit.id)', 'count')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.documentationStatus = :docStatus', {
          docStatus: DocumentationStatus.INCOMPLETE,
        })
        .groupBy('visit.dspId')
        .addGroupBy('dsp.firstName')
        .addGroupBy('dsp.lastName')
        .having('COUNT(visit.id) >= 2')
        .orderBy('count', 'DESC')
        .take(8)
        .getRawMany<{
          entity_id: string;
          first_name: string;
          last_name: string;
          count: string;
        }>(),
      this.actionItemRepository
        .createQueryBuilder('item')
        .leftJoin('item.client', 'client')
        .select('item.clientId', 'entity_id')
        .addSelect('client.firstName', 'first_name')
        .addSelect('client.lastName', 'last_name')
        .addSelect('item.alertType', 'alert_type')
        .addSelect('COUNT(item.id)', 'count')
        .where('item.orgId = :orgId', { orgId })
        .andWhere('item.clientId IS NOT NULL')
        .andWhere('item.status IN (:...statuses)', { statuses: OPEN_ACTION_STATUSES })
        .andWhere('item.createdAt BETWEEN :start AND :end', { start, end })
        .groupBy('item.clientId')
        .addGroupBy('client.firstName')
        .addGroupBy('client.lastName')
        .addGroupBy('item.alertType')
        .having('COUNT(item.id) >= 2')
        .orderBy('count', 'DESC')
        .take(8)
        .getRawMany<{
          entity_id: string;
          first_name: string;
          last_name: string;
          alert_type: string;
          count: string;
        }>(),
    ]);

    return {
      window: windowKey,
      window_label: windowDateLabel(windowKey),
      date_label: formatWindowRange(start, end),
      recurring_dsps: dspDocs.map((row) => ({
        dsp: displayName(row.first_name, row.last_name),
        incomplete_shifts: Number(row.count),
      })),
      recurring_client_alerts: clientAlerts.map((row) => ({
        client: displayName(row.first_name, row.last_name),
        alert_type: row.alert_type || 'unspecified',
        open_count: Number(row.count),
      })),
      note: 'Recurring means 2+ incomplete shifts for a DSP, or 2+ open alerts of the same type for a client.',
    };
  }

  async getDocumentationDelayBreakdown(orgId: string) {
    const now = Date.now();
    const rows = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoin('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.documentationIncompleteAt',
        'visit.endedAt',
        'visit.updatedAt',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false })
      .andWhere('visit.documentationStatus = :docStatus', {
        docStatus: DocumentationStatus.INCOMPLETE,
      })
      .getMany();

    const buckets = { under_24h: 0, between_24_48h: 0, over_48h: 0 };
    const byDsp = new Map<string, number>();
    for (const row of rows) {
      const started =
        row.documentationIncompleteAt || row.endedAt || row.updatedAt;
      const ageHours = started
        ? Math.max(0, (now - new Date(started).getTime()) / 36e5)
        : 0;
      if (ageHours >= 48) buckets.over_48h += 1;
      else if (ageHours >= 24) buckets.between_24_48h += 1;
      else buckets.under_24h += 1;
      const name = displayName(row.dsp?.firstName, row.dsp?.lastName) || 'Unknown DSP';
      byDsp.set(name, (byDsp.get(name) || 0) + 1);
    }

    const dsp_delays = [...byDsp.entries()]
      .map(([dsp, incomplete]) => ({ dsp, incomplete }))
      .sort((a, b) => b.incomplete - a.incomplete)
      .slice(0, 8);

    return {
      total_incomplete: rows.length,
      ...buckets,
      chart_data: [
        { label: 'Under 24h', value: buckets.under_24h },
        { label: '24–48h', value: buckets.between_24_48h },
        { label: 'Over 48h', value: buckets.over_48h },
      ],
      dsp_delays,
    };
  }

  async getSchedulingGaps(orgId: string) {
    const days = buildUpcomingDays(7);
    const coverage = await this.getDspAvailabilityCoverage(orgId);
    const dayCounts = await Promise.all(
      days.map(async (day) => {
        const count = await this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.status NOT IN (:...excluded)', {
            excluded: [SHIFT_STATUS.CANCELLED, SHIFT_STATUS.DRAFT],
          })
          .andWhere(
            new Brackets((qb) => {
              qb.where('visit.scheduledStartAt BETWEEN :start AND :end', {
                start: day.start,
                end: day.end,
              }).orWhere(
                '(visit.scheduledStartAt IS NULL AND visit.dateOfService = :dos)',
                { dos: day.isoDate },
              );
            }),
          )
          .getCount();
        return {
          date: day.isoDate,
          date_label: day.dateLabel === day.isoDate ? day.isoDate : `${day.dateLabel} (${day.isoDate})`,
          scheduled: count,
          gap: count === 0,
        };
      }),
    );

    const emptyDays = dayCounts.filter((day) => day.gap).length;
    return {
      days_ahead: 7,
      empty_days: emptyDays,
      missing_availability: coverage.missing_availability,
      items: dayCounts,
      chart_data: dayCounts.map((day) => ({
        label: day.date.slice(5),
        value: day.scheduled,
      })),
      note: 'A gap is a calendar day in the next 7 days with zero non-cancelled scheduled shifts.',
    };
  }

  async getWeekOverWeekOps(orgId: string) {
    const windows = buildAnalyticsWindows();
    const [thisWeek, lastWeek] = await Promise.all([
      this.opsWindowSnapshot(orgId, windows.this_week.start, windows.this_week.end),
      this.opsWindowSnapshot(orgId, windows.last_week.start, windows.last_week.end),
    ]);

    const keys = [
      'shifts_created',
      'cancelled',
      'rejected',
      'incomplete_docs',
      'open_alerts',
    ] as const;
    const deltas = Object.fromEntries(
      keys.map((key) => [key, thisWeek[key] - lastWeek[key]]),
    ) as Record<(typeof keys)[number], number>;
    const worsening = keys.filter((key) => deltas[key] > 0);

    return {
      this_week: {
        ...thisWeek,
        date_label: formatWindowRange(windows.this_week.start, windows.this_week.end),
      },
      last_week: {
        ...lastWeek,
        date_label: formatWindowRange(windows.last_week.start, windows.last_week.end),
      },
      deltas,
      worsening,
      getting_worse: worsening.length > 0,
      chart_data: keys.map((key) => ({
        label: key.replace(/_/g, ' '),
        value: deltas[key],
      })),
    };
  }

  private async opsWindowSnapshot(orgId: string, start: Date, end: Date) {
    const [shiftsCreated, cancelled, rejected, incompleteDocs, openAlerts] =
      await Promise.all([
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.status = :status', { status: SHIFT_STATUS.CANCELLED })
          .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.status = :status', { status: SHIFT_STATUS.REJECTED })
          .andWhere('visit.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
        this.visitRepository
          .createQueryBuilder('visit')
          .where('visit.orgId = :orgId', { orgId })
          .andWhere('visit.deletedAt IS NULL')
          .andWhere('visit.draft = :draft', { draft: false })
          .andWhere('visit.documentationStatus = :docStatus', {
            docStatus: DocumentationStatus.INCOMPLETE,
          })
          .andWhere(
            '(visit.documentationIncompleteAt BETWEEN :start AND :end OR (visit.documentationIncompleteAt IS NULL AND visit.createdAt BETWEEN :start AND :end))',
            { start, end },
          )
          .getCount(),
        this.actionItemRepository
          .createQueryBuilder('item')
          .where('item.orgId = :orgId', { orgId })
          .andWhere('item.type = :type', { type: ActionItemType.ALERT })
          .andWhere('item.createdAt BETWEEN :start AND :end', { start, end })
          .getCount(),
      ]);

    return {
      shifts_created: shiftsCreated,
      cancelled,
      rejected,
      incomplete_docs: incompleteDocs,
      open_alerts: openAlerts,
    };
  }
}
