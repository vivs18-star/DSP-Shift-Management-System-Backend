import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { ClientCareChangeEvent } from './entities/client-care-change-event.entity';
import {
  ClientCareChangeAcknowledgement,
  ClientCareChangeAckStatus,
} from './entities/client-care-change-acknowledgement.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  buildCarePlanDiffFromChangeFields,
  filterImportantChangedFields,
  hasImportantClientChanges,
} from './important-client-fields.util';
import { hashCarePlanLabelsFromRaw } from './care-plan-diff.util';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { NotificationService } from '@modules/notification/notification.service';

export const CARE_CHANGE_ACK_REQUIRED_CODE = 'CARE_CHANGE_ACK_REQUIRED';

@Injectable()
export class ClientCareChangeService {
  private readonly logger = new Logger(ClientCareChangeService.name);

  constructor(
    @InjectRepository(ClientCareChangeEvent)
    private readonly eventRepository: Repository<ClientCareChangeEvent>,
    @InjectRepository(ClientCareChangeAcknowledgement)
    private readonly ackRepository: Repository<ClientCareChangeAcknowledgement>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly notificationService: NotificationService,
  ) {}

  /**
   * Called after a successful patient update when field-level diffs are known.
   */
  async processPatientFieldUpdate(params: {
    orgId: string;
    clientId: string;
    actorUserId?: string;
    changedFields: Record<string, { oldValue: unknown; newValue: unknown }>;
  }): Promise<ClientCareChangeEvent | null> {
    const important = filterImportantChangedFields(params.changedFields);
    if (Object.keys(important).length === 0) {
      await this.cancelPendingForUnassignedDsps(params.orgId, params.clientId);
      return null;
    }

    return this.dataSource.transaction(async (manager) => {
      const eventRepo = manager.getRepository(ClientCareChangeEvent);
      const ackRepo = manager.getRepository(ClientCareChangeAcknowledgement);

      const carePlanDiff = buildCarePlanDiffFromChangeFields(important);
      const carePlanChange = important.carePlanLabels;

      const event = eventRepo.create({
        orgId: params.orgId,
        clientId: params.clientId,
        createdByUserId: params.actorUserId ?? null,
        changeFields: important,
        carePlanDiff,
        carePlanHashBefore: carePlanChange
          ? hashCarePlanLabelsFromRaw(carePlanChange.oldValue)
          : null,
        carePlanHashAfter: carePlanChange
          ? hashCarePlanLabelsFromRaw(carePlanChange.newValue)
          : null,
      });
      const savedEvent = await eventRepo.save(event);

      const openEvents = await eventRepo.find({
        where: {
          orgId: params.orgId,
          clientId: params.clientId,
          supersededAt: IsNull(),
          id: Not(savedEvent.id),
        },
        select: ['id'],
      });
      if (openEvents.length > 0) {
        const ids = openEvents.map((row) => row.id);
        await eventRepo.update(
          { id: In(ids) },
          {
            supersededAt: new Date(),
            supersededByEventId: savedEvent.id,
          },
        );
      }

      const dspIds = await this.resolveAffectedDspIds(
        params.orgId,
        params.clientId,
        manager,
      );

      for (const dspId of dspIds) {
        const existingPending = await ackRepo.findOne({
          where: {
            orgId: params.orgId,
            clientId: params.clientId,
            dspId,
            status: ClientCareChangeAckStatus.PENDING,
          },
        });

        if (existingPending) {
          existingPending.eventId = savedEvent.id;
          await ackRepo.save(existingPending);
        } else {
          await ackRepo.save(
            ackRepo.create({
              orgId: params.orgId,
              eventId: savedEvent.id,
              clientId: params.clientId,
              dspId,
              status: ClientCareChangeAckStatus.PENDING,
            }),
          );
        }
      }

      await this.cancelPendingForUnassignedDspsInTransaction(
        params.orgId,
        params.clientId,
        dspIds,
        manager,
      );

      void this.notifyDspsOfCareChange(params.orgId, params.clientId, dspIds);

      return savedEvent;
    });
  }

  async cancelPendingForUnassignedDsps(
    orgId: string,
    clientId: string,
  ): Promise<void> {
    const assigned = await this.resolveAffectedDspIds(orgId, clientId);
    const pending = await this.ackRepository.find({
      where: {
        orgId,
        clientId,
        status: ClientCareChangeAckStatus.PENDING,
      },
    });
    const assignedSet = new Set(assigned);
    const toCancel = pending.filter((row) => !assignedSet.has(row.dspId));
    if (toCancel.length === 0) return;

    await this.ackRepository.update(
      { id: In(toCancel.map((row) => row.id)) },
      { status: ClientCareChangeAckStatus.CANCELLED },
    );
  }

  private async cancelPendingForUnassignedDspsInTransaction(
    orgId: string,
    clientId: string,
    assignedDspIds: string[],
    manager: DataSource['manager'],
  ): Promise<void> {
    const ackRepo = manager.getRepository(ClientCareChangeAcknowledgement);
    const pending = await ackRepo.find({
      where: {
        orgId,
        clientId,
        status: ClientCareChangeAckStatus.PENDING,
      },
    });
    const assignedSet = new Set(assignedDspIds);
    const toCancel = pending.filter((row) => !assignedSet.has(row.dspId));
    if (toCancel.length === 0) return;

    await ackRepo.update(
      { id: In(toCancel.map((row) => row.id)) },
      { status: ClientCareChangeAckStatus.CANCELLED },
    );
  }

  private async resolveAffectedDspIds(
    orgId: string,
    clientId: string,
    manager?: DataSource['manager'],
  ): Promise<string[]> {
    const caregiverRepo = manager
      ? manager.getRepository(CaregiverPatient)
      : this.caregiverPatientRepository;
    const visitRepo = manager
      ? manager.getRepository(Visit)
      : this.visitRepository;

    const assignments = await caregiverRepo.find({
      where: { clientId, deletedAt: IsNull() },
      select: ['userId'],
    });
    const fromAssignment = assignments.map((row) => row.userId);

    const scheduledVisits = await visitRepo
      .createQueryBuilder('visit')
      .select('DISTINCT visit.dspId', 'dspId')
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.clientId = :clientId', { clientId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status IN (:...statuses)', {
        statuses: [SHIFT_STATUS.SCHEDULED, SHIFT_STATUS.PENDING_CLOCKIN],
      })
      .getRawMany<{ dspId: string }>();

    const fromSchedule = scheduledVisits
      .map((row) => row.dspId)
      .filter((id): id is string => Boolean(id));

    return [...new Set([...fromAssignment, ...fromSchedule])];
  }

  private async notifyDspsOfCareChange(
    orgId: string,
    clientId: string,
    dspIds: string[],
  ): Promise<void> {
    if (dspIds.length === 0) return;

    try {
      const client = await this.patientRepository.findOne({
        where: { id: clientId, orgId },
        select: ['firstName', 'lastName'],
      });
      const clientName =
        `${client?.firstName ?? ''} ${client?.lastName ?? ''}`.trim() ||
        'Client';

      const payloads = dspIds.map((userId) => ({
        userId,
        event: NotificatinEvent.CLIENT_CARE_CHANGE_ACK_REQUIRED,
        title: 'Client care information updated',
        message: `Review and acknowledge care changes for ${clientName} before your next shift.`,
        status: NotificationStatus.UNREAD,
      }));

      await this.notificationService.saveAndEmitRequiredBulkNotifications(
        payloads,
      );
    } catch (error) {
      this.logger.warn(
        `Care change notifications failed for client ${clientId}: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
    }
  }

  async assertClockInAllowed(params: {
    orgId: string;
    clientId: string;
    dspId: string;
  }): Promise<void> {
    const pending = await this.ackRepository.findOne({
      where: {
        orgId: params.orgId,
        clientId: params.clientId,
        dspId: params.dspId,
        status: ClientCareChangeAckStatus.PENDING,
      },
      relations: ['event'],
      order: { createdAt: 'DESC' },
    });

    if (!pending) return;

    const event = pending.event;
    if (!event || event.supersededAt) {
      return;
    }

    const client = await this.patientRepository.findOne({
      where: { id: params.clientId },
      select: ['firstName', 'lastName'],
    });
    const clientName =
      `${client?.firstName ?? ''} ${client?.lastName ?? ''}`.trim() ||
      'this client';

    throw new BadRequestException({
      code: CARE_CHANGE_ACK_REQUIRED_CODE,
      message: `Acknowledge updated care information for ${clientName} before clocking in.`,
      eventId: event.id,
      clientId: params.clientId,
      acknowledgementId: pending.id,
    });
  }

  async listPendingForDsp(user: AuthTokenPayload, clientId?: string) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can list pending care change acknowledgements',
      );
    }
    const orgId = user.org_id;
    const dspId = user.id;
    if (!orgId || !dspId) {
      throw new BadRequestException('Invalid user context');
    }

    const qb = this.ackRepository
      .createQueryBuilder('ack')
      .innerJoinAndSelect('ack.event', 'event')
      .innerJoinAndSelect('ack.client', 'client')
      .where('ack.org_id = :orgId', { orgId })
      .andWhere('ack.dsp_id = :dspId', { dspId })
      .andWhere('ack.status = :status', {
        status: ClientCareChangeAckStatus.PENDING,
      })
      .andWhere('event.superseded_at IS NULL');

    if (clientId?.trim()) {
      qb.andWhere('ack.client_id = :clientId', { clientId: clientId.trim() });
    }

    qb.orderBy('event.created_at', 'DESC');

    const rows = await qb.getMany();

    const payload = rows.map((row) => ({
      acknowledgementId: row.id,
      eventId: row.eventId,
      clientId: row.clientId,
      clientName:
        `${row.client?.firstName ?? ''} ${row.client?.lastName ?? ''}`.trim() ||
        'Client',
      createdAt: row.event.createdAt,
      changeFields: row.event.changeFields,
      carePlanDiff: row.event.carePlanDiff,
    }));

    return successResponse(
      payload,
      payload.length > 0
        ? 'Pending care change acknowledgements retrieved'
        : 'No care change acknowledgements required',
    );
  }

  async acknowledge(
    eventId: string,
    user: AuthTokenPayload,
    visitId?: string,
  ) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can acknowledge care changes',
      );
    }
    const orgId = user.org_id;
    const dspId = user.id;
    if (!orgId || !dspId) {
      throw new BadRequestException('Invalid user context');
    }

    const ack = await this.ackRepository.findOne({
      where: {
        eventId,
        orgId,
        dspId,
        status: ClientCareChangeAckStatus.PENDING,
      },
      relations: ['event'],
    });

    if (!ack) {
      throw new NotFoundException('Pending acknowledgement not found');
    }

    if (ack.event?.supersededAt) {
      throw new BadRequestException(
        'This care change was superseded; refresh pending acknowledgements',
      );
    }

    if (visitId?.trim()) {
      const visit = await this.visitRepository.findOne({
        where: { id: visitId.trim(), orgId, dspId, deletedAt: IsNull() },
      });
      if (!visit) {
        throw new BadRequestException('Visit not found for acknowledgement');
      }
    }

    const now = new Date();
    ack.status = ClientCareChangeAckStatus.ACKNOWLEDGED;
    ack.acknowledgedAt = now;
    ack.acknowledgedByUserId = dspId;
    ack.acknowledgedFromVisitId = visitId?.trim() || null;
    await this.ackRepository.save(ack);

    return successResponse(
      {
        eventId,
        acknowledgementId: ack.id,
        acknowledgedAt: now.toISOString(),
      },
      'Care change acknowledged',
    );
  }

  async listEventsForClient(clientId: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const events = await this.eventRepository.find({
      where: { orgId, clientId },
      order: { createdAt: 'DESC' },
      take: 50,
    });

    return successResponse(events);
  }

  async getEventEngagement(eventId: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const event = await this.eventRepository.findOne({
      where: { id: eventId, orgId },
    });
    if (!event) {
      throw new NotFoundException('Care change event not found');
    }

    const acks = await this.ackRepository.find({
      where: { eventId, orgId },
      relations: ['dsp'],
    });

    const mapUser = (ack: ClientCareChangeAcknowledgement) => ({
      userId: ack.dspId,
      firstName: ack.dsp?.firstName ?? '',
      lastName: ack.dsp?.lastName ?? '',
      acknowledgedAt: ack.acknowledgedAt?.toISOString() ?? null,
    });

    const pending = acks
      .filter((row) => row.status === ClientCareChangeAckStatus.PENDING)
      .map(mapUser);
    const acknowledged = acks
      .filter((row) => row.status === ClientCareChangeAckStatus.ACKNOWLEDGED)
      .map(mapUser);

    return successResponse({
      eventId: event.id,
      clientId: event.clientId,
      createdAt: event.createdAt,
      changeFields: event.changeFields,
      carePlanDiff: event.carePlanDiff,
      pending,
      acknowledged,
    });
  }

  /** Exported for tests and patient update guard. */
  hasImportantClientChanges(
    changedFields: Record<string, { oldValue: unknown; newValue: unknown }>,
  ): boolean {
    return hasImportantClientChanges(changedFields);
  }
}
