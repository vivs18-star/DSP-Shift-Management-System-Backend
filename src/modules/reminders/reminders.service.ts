import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { In, IsNull, Repository } from 'typeorm';
import {
  AcknowledgeReminderDto,
  CreateReminderDto,
  DueRemindersQueryDto,
  UpdateClientReminderAssignmentsDto,
  UpdateReminderDto,
} from './dto/reminder.dto';
import { ClientReminderAssignment } from './entities/client-reminder-assignment.entity';
import {
  ReminderAcknowledgement,
  ReminderOccurrenceType,
} from './entities/reminder-acknowledgement.entity';
import { Reminder } from './entities/reminder.entity';

@Injectable()
export class RemindersService {
  constructor(
    @InjectRepository(Reminder)
    private readonly reminderRepository: Repository<Reminder>,
    @InjectRepository(ClientReminderAssignment)
    private readonly assignmentRepository: Repository<ClientReminderAssignment>,
    @InjectRepository(ReminderAcknowledgement)
    private readonly acknowledgementRepository: Repository<ReminderAcknowledgement>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
  ) {}

  async findAll(orgId: string) {
    const reminders = await this.reminderRepository.find({
      where: { orgId },
      order: { createdAt: 'DESC' },
    });
    return successResponse(reminders, 'Reminders fetched');
  }

  async create(orgId: string, actorUserId: string, dto: CreateReminderDto) {
    const reminder = this.reminderRepository.create({
      orgId,
      title: dto.title.trim(),
      body: dto.body.trim(),
      isRequired: dto.isRequired,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    const saved = await this.reminderRepository.save(reminder);
    return successResponse(saved, 'Reminder created');
  }

  async update(
    id: string,
    orgId: string,
    actorUserId: string,
    dto: UpdateReminderDto,
  ) {
    const reminder = await this.reminderRepository.findOne({
      where: { id, orgId },
    });
    if (!reminder) {
      throw new NotFoundException('Reminder not found');
    }

    if (dto.title !== undefined) reminder.title = dto.title.trim();
    if (dto.body !== undefined) reminder.body = dto.body.trim();
    if (dto.isRequired !== undefined) reminder.isRequired = dto.isRequired;
    if (dto.isActive !== undefined) reminder.isActive = dto.isActive;
    reminder.updatedBy = actorUserId;

    const saved = await this.reminderRepository.save(reminder);
    return successResponse(saved, 'Reminder updated');
  }

  async remove(id: string, orgId: string, actorUserId: string) {
    const reminder = await this.reminderRepository.findOne({
      where: { id, orgId },
    });
    if (!reminder) {
      throw new NotFoundException('Reminder not found');
    }
    reminder.deletedBy = actorUserId;
    reminder.isActive = false;
    await this.reminderRepository.save(reminder);
    await this.reminderRepository.softRemove(reminder);
    return successResponse({ id }, 'Reminder deleted');
  }

  async getClientAssignments(clientId: string, orgId: string) {
    await this.ensureClientInOrg(clientId, orgId);
    const assignments = await this.assignmentRepository.find({
      where: { orgId, clientId },
      relations: { reminder: true },
      order: { createdAt: 'ASC' },
    });
    return successResponse(assignments, 'Client reminders fetched');
  }

  async replaceClientAssignments(
    clientId: string,
    orgId: string,
    actorUserId: string,
    dto: UpdateClientReminderAssignmentsDto,
  ) {
    await this.ensureClientInOrg(clientId, orgId);
    this.validateAssignments(dto);

    const reminderIds = dto.assignments.map(
      (assignment) => assignment.reminderId,
    );
    if (reminderIds.length > 0) {
      const activeReminders = await this.reminderRepository.find({
        where: { id: In(reminderIds), orgId, isActive: true },
      });
      if (activeReminders.length !== new Set(reminderIds).size) {
        throw new BadRequestException('One or more reminders were not found');
      }
    }

    await this.assignmentRepository.manager.transaction(async (manager) => {
      await manager.softDelete(ClientReminderAssignment, { orgId, clientId });
      if (dto.assignments.length === 0) return;

      const payload = dto.assignments.map((assignment) =>
        manager.create(ClientReminderAssignment, {
          orgId,
          clientId,
          reminderId: assignment.reminderId,
          beginningOfShift: assignment.beginningOfShift,
          endOfShift: assignment.endOfShift,
          intervalHours: assignment.intervalHours ?? null,
          createdBy: actorUserId,
          updatedBy: actorUserId,
        }),
      );
      await manager.save(payload);
    });

    return this.getClientAssignments(clientId, orgId);
  }

  async getDueReminders(user: AuthTokenPayload, query: DueRemindersQueryDto) {
    if (!user.id || !user.org_id) {
      throw new ForbiddenException('Unauthorized access');
    }
    const visit = await this.getVisitForDsp(
      query.visitId,
      user.id,
      user.org_id,
    );
    await this.ensureDspAssignedToClient(user.id, visit.clientId);

    const occurrenceKey = this.buildOccurrenceKey(
      query.visitId,
      query.eventType,
      query.elapsedHours,
    );

    const assignments = await this.assignmentRepository
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.reminder', 'reminder')
      .where('assignment.org_id = :orgId', { orgId: user.org_id })
      .andWhere('assignment.patient_id = :clientId', {
        clientId: visit.clientId,
      })
      .andWhere('reminder.is_active = true')
      .andWhere('reminder.deleted_at IS NULL')
      .andWhere('assignment.deleted_at IS NULL')
      .orderBy('assignment.created_at', 'ASC')
      .getMany();

    const dueAssignments = assignments.filter((assignment) =>
      this.isAssignmentDue(assignment, query),
    );

    const requiredAssignmentIds = dueAssignments
      .filter((assignment) => assignment.reminder?.isRequired)
      .map((assignment) => assignment.id);

    let acknowledgedAssignmentIds = new Set<string>();
    if (requiredAssignmentIds.length > 0) {
      const acknowledgements = await this.acknowledgementRepository.find({
        where: {
          dspId: user.id,
          visitId: query.visitId,
          occurrenceKey,
          assignmentId: In(requiredAssignmentIds),
        },
      });
      acknowledgedAssignmentIds = new Set(
        acknowledgements.map((ack) => ack.assignmentId),
      );
    }

    const due = dueAssignments
      .filter(
        (assignment) =>
          !assignment.reminder?.isRequired ||
          !acknowledgedAssignmentIds.has(assignment.id),
      )
      .map((assignment) => ({
        assignmentId: assignment.id,
        reminderId: assignment.reminderId,
        title: assignment.reminder.title,
        body: assignment.reminder.body,
        isRequired: assignment.reminder.isRequired,
        occurrenceType: query.eventType,
        occurrenceKey,
      }));

    return successResponse(due, 'Due reminders fetched');
  }

  async acknowledge(user: AuthTokenPayload, dto: AcknowledgeReminderDto) {
    if (!user.id || !user.org_id) {
      throw new ForbiddenException('Unauthorized access');
    }

    const visit = await this.getVisitForDsp(dto.visitId, user.id, user.org_id);
    await this.ensureDspAssignedToClient(user.id, visit.clientId);

    const assignment = await this.assignmentRepository.findOne({
      where: {
        id: dto.assignmentId,
        orgId: user.org_id,
        clientId: visit.clientId,
      },
      relations: { reminder: true },
    });
    if (!assignment || !assignment.reminder?.isActive) {
      throw new NotFoundException('Reminder assignment not found');
    }
    if (!assignment.reminder.isRequired) {
      throw new BadRequestException('Only required reminders can be confirmed');
    }
    if (
      !this.isOccurrenceKeyValid(
        dto.visitId,
        dto.occurrenceType,
        dto.occurrenceKey,
      )
    ) {
      throw new BadRequestException('Invalid reminder occurrence');
    }

    const acknowledgement = this.acknowledgementRepository.create({
      orgId: user.org_id,
      reminderId: assignment.reminderId,
      assignmentId: assignment.id,
      clientId: visit.clientId,
      visitId: visit.id,
      dspId: user.id,
      occurrenceType: dto.occurrenceType,
      occurrenceKey: dto.occurrenceKey,
      acknowledgedAt: new Date(),
    });

    try {
      const saved = await this.acknowledgementRepository.save(acknowledgement);
      return successResponse(saved, 'Reminder confirmed');
    } catch {
      throw new ConflictException('Reminder was already confirmed');
    }
  }

  private validateAssignments(dto: UpdateClientReminderAssignmentsDto) {
    const seen = new Set<string>();
    for (const assignment of dto.assignments) {
      if (seen.has(assignment.reminderId)) {
        throw new BadRequestException('A reminder can only be assigned once');
      }
      seen.add(assignment.reminderId);

      const hasInterval =
        assignment.intervalHours !== undefined &&
        assignment.intervalHours !== null;
      if (
        !assignment.beginningOfShift &&
        !assignment.endOfShift &&
        !hasInterval
      ) {
        throw new BadRequestException(
          'Each assigned reminder needs at least one frequency',
        );
      }
    }
  }

  private async ensureClientInOrg(clientId: string, orgId: string) {
    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
    });
    if (!patient) {
      throw new NotFoundException('Client not found');
    }
    return patient;
  }

  private async getVisitForDsp(visitId: string, dspId: string, orgId: string) {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId, dspId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found');
    }
    return visit;
  }

  private async ensureDspAssignedToClient(dspId: string, clientId: string) {
    const assignment = await this.caregiverPatientRepository.findOne({
      where: {
        userId: dspId,
        clientId,
        deletedAt: IsNull(),
      },
    });
    if (!assignment) {
      throw new ForbiddenException('DSP is not assigned to this client');
    }
  }

  private isAssignmentDue(
    assignment: ClientReminderAssignment,
    query: DueRemindersQueryDto,
  ) {
    switch (query.eventType) {
      case ReminderOccurrenceType.SHIFT_START:
        return assignment.beginningOfShift;
      case ReminderOccurrenceType.SHIFT_END:
        return assignment.endOfShift;
      case ReminderOccurrenceType.INTERVAL:
        return (
          !!assignment.intervalHours &&
          !!query.elapsedHours &&
          query.elapsedHours <= 12 &&
          query.elapsedHours % assignment.intervalHours === 0
        );
      default:
        return false;
    }
  }

  private buildOccurrenceKey(
    visitId: string,
    occurrenceType: ReminderOccurrenceType,
    elapsedHours?: number,
  ) {
    if (occurrenceType === ReminderOccurrenceType.INTERVAL) {
      if (!elapsedHours) {
        throw new BadRequestException('Elapsed hours are required');
      }
      return `${visitId}:INTERVAL:${elapsedHours}`;
    }
    if (occurrenceType === ReminderOccurrenceType.SHIFT_START) {
      return `${visitId}:SHIFT_START`;
    }
    return `${visitId}:SHIFT_END`;
  }

  private isOccurrenceKeyValid(
    visitId: string,
    occurrenceType: ReminderOccurrenceType,
    occurrenceKey: string,
  ) {
    if (occurrenceType === ReminderOccurrenceType.INTERVAL) {
      const match = occurrenceKey.match(
        new RegExp(`^${visitId}:INTERVAL:([1-9]|1[0-2])$`),
      );
      return Boolean(match);
    }
    return occurrenceKey === this.buildOccurrenceKey(visitId, occurrenceType);
  }
}
