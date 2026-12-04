import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { Roles, SHIFT_STATUS, UserStatus } from '@common/constants';
import {
  ActionItem,
  ActionItemStatus,
} from '@modules/action-item/entities/action-item.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  DocumentationStatus,
  Visit,
} from '@modules/visit/entities/visit.entity';
import { clampLimit, displayName, str } from './tools/phi';

const OPEN_ACTION_STATUSES = [
  ActionItemStatus.OPEN,
  ActionItemStatus.IN_PROGRESS,
  ActionItemStatus.PENDING,
  ActionItemStatus.ACKNOWLEDGED,
  ActionItemStatus.REOPENED,
  ActionItemStatus.PENDING_VERIFICATION,
];

@Injectable()
export class AiAnalyticsLookupProvider {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    @InjectRepository(SupportTicket)
    private readonly ticketRepository: Repository<SupportTicket>,
  ) {}

  async searchClients(orgId: string, query: string, limitArg?: unknown) {
    const limit = clampLimit(limitArg);
    const q = str(query).trim();

    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .select([
        'patient.id',
        'patient.firstName',
        'patient.lastName',
        'patient.status',
        'patient.createdAt',
      ])
      .where('patient.orgId = :orgId', { orgId })
      .andWhere('patient.deletedAt IS NULL');

    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('patient.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('patient.lastName ILIKE :q', { q: `%${q}%` })
            .orWhere("CONCAT(patient.firstName, ' ', patient.lastName) ILIKE :q", {
              q: `%${q}%`,
            });
        }),
      );
    }

    const rows = await qb.orderBy('patient.createdAt', 'DESC').take(limit).getMany();

    return {
      query: q || null,
      items: rows.map((row) => ({
        id: row.id,
        name: displayName(row.firstName, row.lastName),
        status: row.status,
      })),
    };
  }

  async getClientSummary(orgId: string, clientId: string) {
    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        status: true,
        availableHours: true,
        createdAt: true,
      },
    });
    if (!patient) {
      throw new NotFoundException('Client not found');
    }

    const recentVisits = await this.visitRepository.count({
      where: { orgId, clientId: patient.id, draft: false },
    });

    return {
      id: patient.id,
      name: displayName(patient.firstName, patient.lastName),
      status: patient.status,
      available_hours: patient.availableHours ?? null,
      total_visits: recentVisits,
      created_at: patient.createdAt,
    };
  }

  async searchDsps(orgId: string, query: string, limitArg?: unknown) {
    const limit = clampLimit(limitArg);
    const q = str(query).trim();

    const qb = this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.role', 'role')
      .innerJoin('user.userOrgs', 'userOrg')
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.email',
        'user.status',
        'user.createdAt',
      ])
      .where('userOrg.orgId = :orgId', { orgId })
      .andWhere('role.slug = :slug', { slug: Roles.DSP })
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE });

    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('user.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('user.lastName ILIKE :q', { q: `%${q}%` })
            .orWhere('user.email ILIKE :q', { q: `%${q}%` });
        }),
      );
    }

    const rows = await qb.orderBy('user.createdAt', 'DESC').take(limit).getMany();

    return {
      query: q || null,
      items: rows.map((row) => ({
        id: row.id,
        name: displayName(row.firstName, row.lastName),
        status: row.status,
      })),
    };
  }

  async getDspSummary(orgId: string, dspId: string) {
    const dsp = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.role', 'role')
      .innerJoin('user.userOrgs', 'userOrg')
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.email',
        'user.status',
        'user.createdAt',
      ])
      .where('user.id = :dspId', { dspId })
      .andWhere('userOrg.orgId = :orgId', { orgId })
      .andWhere('role.slug = :slug', { slug: Roles.DSP })
      .getOne();

    if (!dsp) {
      throw new NotFoundException('DSP not found');
    }

    const [visitCount, runningShifts] = await Promise.all([
      this.visitRepository.count({
        where: { orgId, dspId: dsp.id, draft: false },
      }),
      this.visitRepository.count({
        where: {
          orgId,
          dspId: dsp.id,
          status: SHIFT_STATUS.RUNNING,
          draft: false,
        },
      }),
    ]);

    return {
      id: dsp.id,
      name: displayName(dsp.firstName, dsp.lastName),
      status: dsp.status,
      total_visits: visitCount,
      running_shifts: runningShifts,
      created_at: dsp.createdAt,
    };
  }

  async searchVisits(
    orgId: string,
    args: Record<string, unknown>,
  ) {
    const limit = clampLimit(args.limit);
    const q = str(args.query).trim();
    const status = args.status ? str(args.status) : undefined;

    const qb = this.visitRepository
      .createQueryBuilder('visit')
      .leftJoin('visit.patient', 'patient')
      .leftJoin('visit.dsp', 'dsp')
      .select([
        'visit.id',
        'visit.status',
        'visit.documentationStatus',
        'visit.startedAt',
        'visit.endedAt',
        'visit.serviceType',
        'patient.firstName',
        'patient.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.draft = :draft', { draft: false });

    if (status) {
      qb.andWhere('visit.status = :status', { status });
    }
    if (args.client_id) {
      qb.andWhere('visit.clientId = :clientId', { clientId: str(args.client_id) });
    }
    if (args.dsp_id) {
      qb.andWhere('visit.dspId = :dspId', { dspId: str(args.dsp_id) });
    }
    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('patient.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('patient.lastName ILIKE :q', { q: `%${q}%` })
            .orWhere('dsp.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('dsp.lastName ILIKE :q', { q: `%${q}%` })
            .orWhere('visit.serviceType ILIKE :q', { q: `%${q}%` });
        }),
      );
    }

    const rows = await qb.orderBy('visit.startedAt', 'DESC').take(limit).getMany();

    return {
      query: q || null,
      status: status ?? null,
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        documentation_status: row.documentationStatus,
        client_name: displayName(row.patient?.firstName, row.patient?.lastName),
        dsp_name: displayName(row.dsp?.firstName, row.dsp?.lastName),
        started_at: row.startedAt,
        ended_at: row.endedAt ?? null,
        service_type: row.serviceType ?? null,
      })),
    };
  }

  async getVisitSummary(orgId: string, visitId: string) {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId, orgId, draft: false },
      relations: { patient: true, dsp: true },
      select: {
        id: true,
        status: true,
        documentationStatus: true,
        startedAt: true,
        endedAt: true,
        submittedAt: true,
        serviceType: true,
        aiIncidentDetected: true,
        patient: { id: true, firstName: true, lastName: true },
        dsp: { id: true, firstName: true, lastName: true },
      },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    return {
      id: visit.id,
      status: visit.status,
      documentation_status: visit.documentationStatus,
      client: {
        id: visit.patient?.id,
        name: displayName(visit.patient?.firstName, visit.patient?.lastName),
      },
      dsp: {
        id: visit.dsp?.id,
        name: displayName(visit.dsp?.firstName, visit.dsp?.lastName),
      },
      started_at: visit.startedAt,
      ended_at: visit.endedAt ?? null,
      submitted_at: visit.submittedAt ?? null,
      service_type: visit.serviceType ?? null,
      ai_incident_detected: Boolean(visit.aiIncidentDetected),
    };
  }

  async searchActionItems(orgId: string, args: Record<string, unknown>) {
    const limit = clampLimit(args.limit);
    const q = str(args.query).trim();
    const type = args.type ? str(args.type) : undefined;
    const status = args.status ? str(args.status) : undefined;

    const qb = this.actionItemRepository
      .createQueryBuilder('item')
      .leftJoin('item.client', 'client')
      .leftJoin('item.dsp', 'dsp')
      .select([
        'item.id',
        'item.title',
        'item.type',
        'item.status',
        'item.priority',
        'item.alertType',
        'item.createdAt',
        'client.firstName',
        'client.lastName',
        'dsp.firstName',
        'dsp.lastName',
      ])
      .where('item.orgId = :orgId', { orgId });

    if (type) {
      qb.andWhere('item.type = :type', { type });
    }
    if (status) {
      qb.andWhere('item.status = :status', { status });
    } else {
      qb.andWhere('item.status IN (:...statuses)', { statuses: OPEN_ACTION_STATUSES });
    }
    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('item.title ILIKE :q', { q: `%${q}%` })
            .orWhere('client.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('client.lastName ILIKE :q', { q: `%${q}%` })
            .orWhere('dsp.firstName ILIKE :q', { q: `%${q}%` })
            .orWhere('dsp.lastName ILIKE :q', { q: `%${q}%` });
        }),
      );
    }

    const rows = await qb.orderBy('item.createdAt', 'DESC').take(limit).getMany();

    return {
      query: q || null,
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        type: row.type,
        status: row.status,
        priority: row.priority,
        alert_type: row.alertType ?? null,
        client_name: displayName(row.client?.firstName, row.client?.lastName),
        dsp_name: displayName(row.dsp?.firstName, row.dsp?.lastName),
        created_at: row.createdAt,
      })),
    };
  }

  async getActionItemDetail(orgId: string, actionItemId: string) {
    const item = await this.actionItemRepository.findOne({
      where: { id: actionItemId, orgId },
      relations: { client: true, dsp: true },
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        priority: true,
        alertType: true,
        visitId: true,
        createdAt: true,
        updatedAt: true,
        client: { id: true, firstName: true, lastName: true },
        dsp: { id: true, firstName: true, lastName: true },
      },
    });
    if (!item) {
      throw new NotFoundException('Action item not found');
    }

    return {
      id: item.id,
      title: item.title,
      type: item.type,
      status: item.status,
      priority: item.priority,
      alert_type: item.alertType ?? null,
      visit_id: item.visitId ?? null,
      client: item.client
        ? {
            id: item.client.id,
            name: displayName(item.client.firstName, item.client.lastName),
          }
        : null,
      dsp: item.dsp
        ? {
            id: item.dsp.id,
            name: displayName(item.dsp.firstName, item.dsp.lastName),
          }
        : null,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
    };
  }

  async searchSupportTickets(orgId: string, args: Record<string, unknown>) {
    const limit = clampLimit(args.limit);
    const q = str(args.query).trim();
    const status = args.status ? str(args.status) : undefined;
    const priority = args.priority ? str(args.priority) : undefined;

    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .select([
        'ticket.id',
        'ticket.ticketNumber',
        'ticket.subject',
        'ticket.status',
        'ticket.priority',
        'ticket.issueCategory',
        'ticket.createdAt',
      ])
      .where('ticket.orgId = :orgId', { orgId })
      .andWhere('ticket.deletedAt IS NULL');

    if (status) {
      qb.andWhere('ticket.status = :status', { status });
    }
    if (priority) {
      qb.andWhere('ticket.priority = :priority', { priority });
    }
    if (q) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('ticket.ticketNumber ILIKE :q', { q: `%${q}%` })
            .orWhere('ticket.subject ILIKE :q', { q: `%${q}%` });
        }),
      );
    }

    const rows = await qb.orderBy('ticket.createdAt', 'DESC').take(limit).getMany();

    return {
      query: q || null,
      items: rows.map((row) => ({
        id: row.id,
        ticket_number: row.ticketNumber,
        subject: row.subject,
        status: row.status,
        priority: row.priority,
        category: row.issueCategory,
        created_at: row.createdAt,
      })),
    };
  }

  async getSupportTicketDetail(orgId: string, ticketId: string) {
    const ticket = await this.ticketRepository.findOne({
      where: { id: ticketId, orgId },
      select: {
        id: true,
        ticketNumber: true,
        subject: true,
        status: true,
        priority: true,
        issueCategory: true,
        source: true,
        createdAt: true,
        updatedAt: true,
        visitId: true,
        patientId: true,
        dspUserId: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException('Support ticket not found');
    }

    return {
      id: ticket.id,
      ticket_number: ticket.ticketNumber,
      subject: ticket.subject,
      status: ticket.status,
      priority: ticket.priority,
      category: ticket.issueCategory,
      source: ticket.source,
      visit_id: ticket.visitId ?? null,
      client_id: ticket.patientId ?? null,
      dsp_id: ticket.dspUserId ?? null,
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
    };
  }
}
