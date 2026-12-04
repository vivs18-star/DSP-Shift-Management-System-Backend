import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  CalendarQueryDto,
  CancelMultipleShiftOccurrenceItemDto,
  CreateScheduleExceptionDto,
  CreateShiftScheduleDto,
  RescheduleShiftOccurrenceDto,
  ScheduleSlotDto,
  UpdateShiftScheduleDto,
} from './dto/shift-schedule.dto';
import { ShiftSchedule } from './entities/shift-schedule.entity';
import { ShiftScheduleException } from './entities/shift-schedule-exception.entity';
import { ShiftScheduleSlot } from './entities/shift-schedule-slot.entity';
import { ShiftScheduleMaterializerService } from './shift-schedule-materializer.service';
import {
  expandOccurrences,
  resolveOccurrenceWindow,
} from './utils/occurrence-expander.util';
import { normalizeOccurrenceDate } from './utils/occurrence-date.util';
import { normalizeScheduleTimeValue } from './utils/time.util';
import { DspAvailabilityService } from '@modules/dsp-availability/dsp-availability.service';
import {
  SHIFT_SCHEDULE_EXCEPTION_TYPE,
  SHIFT_SCHEDULE_STATUS,
  ShiftScheduleRecurrence,
} from './shift-schedule.types';

@Injectable()
export class ShiftScheduleService {
  constructor(
    @InjectRepository(ShiftSchedule)
    private readonly scheduleRepo: Repository<ShiftSchedule>,
    @InjectRepository(ShiftScheduleSlot)
    private readonly slotRepo: Repository<ShiftScheduleSlot>,
    @InjectRepository(ShiftScheduleException)
    private readonly exceptionRepo: Repository<ShiftScheduleException>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly materializer: ShiftScheduleMaterializerService,
    private readonly dspAvailabilityService: DspAvailabilityService,
  ) {}

  async create(dto: CreateShiftScheduleDto, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) throw new BadRequestException('Organization required');

    await this.validateSlots(dto.clientId, dto.slots);
    const startTime = normalizeScheduleTimeValue(dto.startTime);
    const endTime = normalizeScheduleTimeValue(dto.endTime);
    this.validateTimeWindow(startTime, endTime);
    await this.validateDspAvailabilityForSchedule(
      orgId,
      dto.slots,
      startTime,
      endTime,
      dto.recurrence,
    );

    const skippedDates = await this.computeSkippedExcludeDates(
      orgId,
      dto.slots,
      dto.recurrence,
    );

    const schedule = await this.scheduleRepo.save(
      this.scheduleRepo.create({
        orgId,
        clientId: dto.clientId,
        startTime,
        endTime,
        recurrence: dto.recurrence,
        serviceType: dto.serviceType ?? null,
        notes: dto.notes ?? null,
        status: SHIFT_SCHEDULE_STATUS.ACTIVE,
        createdBy: user.id,
      }),
    );

    await this.slotRepo.save(
      dto.slots.map((slot) =>
        this.slotRepo.create({
          scheduleId: schedule.id,
          dspId: slot.dspId,
          slotOrder: slot.slotOrder,
        }),
      ),
    );

    const materialized = await this.materializer.materialize(schedule.id, {
      throughRecurrenceEnd: true,
    });
    const full = await this.findOne(schedule.id, user);
    const warnings: string[] = [];
    const materializedCount = materialized.created + materialized.updated;

    if (materialized.occurrenceCount === 0) {
      warnings.push(
        'No shift dates matched the recurrence pattern in the schedulable date range.',
      );
    } else if (materializedCount === 0) {
      warnings.push(
        'Matching shift dates were found, but no visits could be created or updated.',
      );
    }

    return {
      schedule: full,
      materializedCount,
      occurrenceCount: materialized.occurrenceCount,
      warnings,
      skippedDates,
    };
  }

  async findAll(
    user: AuthTokenPayload,
    filters: { dspId?: string; clientId?: string; status?: string },
  ) {
    const qb = this.scheduleRepo
      .createQueryBuilder('schedule')
      .leftJoinAndSelect('schedule.slots', 'slots')
      .leftJoinAndSelect('slots.dsp', 'dsp')
      .leftJoinAndSelect('schedule.client', 'client')
      .where('schedule.orgId = :orgId', { orgId: requireOrgId(user) });

    if (filters.clientId) {
      qb.andWhere('schedule.clientId = :clientId', {
        clientId: filters.clientId,
      });
    }
    if (filters.status) {
      qb.andWhere('schedule.status = :status', { status: filters.status });
    }
    if (filters.dspId) {
      qb.andWhere('slots.dspId = :dspId', { dspId: filters.dspId });
    }

    return qb.orderBy('schedule.createdAt', 'DESC').getMany();
  }

  async findOne(id: string, user: AuthTokenPayload) {
    const schedule = await this.scheduleRepo.findOne({
      where: { id, orgId: requireOrgId(user) },
      relations: ['slots', 'slots.dsp', 'client', 'exceptions'],
    });
    if (!schedule) throw new NotFoundException('Schedule not found');
    return schedule;
  }

  async update(
    id: string,
    dto: UpdateShiftScheduleDto,
    user: AuthTokenPayload,
  ) {
    const schedule = await this.findOne(id, user);
    if (dto.slots) {
      await this.validateSlots(schedule.clientId, dto.slots);
      await this.slotRepo.delete({ scheduleId: id });
      await this.slotRepo.save(
        dto.slots.map((s) =>
          this.slotRepo.create({
            scheduleId: id,
            dspId: s.dspId,
            slotOrder: s.slotOrder,
          }),
        ),
      );
    }
    if (dto.startTime) {
      dto.startTime = normalizeScheduleTimeValue(dto.startTime);
    }
    if (dto.endTime) {
      dto.endTime = normalizeScheduleTimeValue(dto.endTime);
    }

    const nextStartTime = dto.startTime ?? schedule.startTime;
    const nextEndTime = dto.endTime ?? schedule.endTime;
    // MED-BUG-01: validate the merged window on every update, so a partial
    // update (only startTime or only endTime) cannot create a zero-length
    // shift that the hours reconciler would retry forever.
    if (dto.startTime || dto.endTime) {
      this.validateTimeWindow(
        normalizeScheduleTimeValue(nextStartTime),
        normalizeScheduleTimeValue(nextEndTime),
      );
    }
    const nextRecurrence = dto.recurrence ?? schedule.recurrence;
    const nextSlots =
      dto.slots ??
      (schedule.slots ?? []).map((slot) => ({
        dspId: slot.dspId,
        slotOrder: slot.slotOrder as 1 | 2,
      }));

    if (dto.slots || dto.startTime || dto.endTime || dto.recurrence) {
      await this.validateDspAvailabilityForSchedule(
        requireOrgId(user),
        nextSlots,
        nextStartTime,
        nextEndTime,
        nextRecurrence,
      );
    }
    await this.scheduleRepo.update(id, {
      ...(dto.startTime ? { startTime: dto.startTime } : {}),
      ...(dto.endTime ? { endTime: dto.endTime } : {}),
      ...(dto.recurrence ? { recurrence: dto.recurrence } : {}),
      ...(dto.serviceType !== undefined
        ? { serviceType: dto.serviceType }
        : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    await this.materializer.materialize(id, { throughRecurrenceEnd: true });
    return this.findOne(id, user);
  }

  async pause(id: string, user: AuthTokenPayload) {
    // Ownership check before writing: cross-org ids resolve to 404.
    await this.findOne(id, user);
    await this.scheduleRepo.update(id, {
      status: SHIFT_SCHEDULE_STATUS.PAUSED,
    });
    // MED-BUG-02: a paused schedule must not leave generated shifts live.
    // Cancel future SCHEDULED visits the way end() does; RUNNING and finished
    // visits are left alone. resume() re-materializes them.
    await this.materializer.cancelFutureScheduled(id);
    return this.findOne(id, user);
  }

  async resume(id: string, user: AuthTokenPayload) {
    await this.findOne(id, user);
    await this.scheduleRepo.update(id, {
      status: SHIFT_SCHEDULE_STATUS.ACTIVE,
    });
    await this.materializer.materialize(id, { throughRecurrenceEnd: true });
    return this.findOne(id, user);
  }

  async end(id: string, user: AuthTokenPayload) {
    await this.findOne(id, user);
    await this.scheduleRepo.update(id, { status: SHIFT_SCHEDULE_STATUS.ENDED });
    await this.materializer.cancelFutureScheduled(id);
    return this.findOne(id, user);
  }

  async endSchedulesWithTwoSlotsForClient(clientId: string): Promise<void> {
    const schedules = await this.scheduleRepo.find({
      where: { clientId, status: SHIFT_SCHEDULE_STATUS.ACTIVE },
      relations: ['slots'],
    });
    for (const schedule of schedules) {
      if ((schedule.slots?.length ?? 0) >= 2) {
        await this.scheduleRepo.update(schedule.id, {
          status: SHIFT_SCHEDULE_STATUS.ENDED,
        });
        await this.materializer.cancelFutureScheduled(schedule.id);
      }
    }
  }

  async cancelOccurrence(
    id: string,
    occurrenceDate: string,
    user: AuthTokenPayload,
    reason?: string,
  ) {
    return this.addException(
      id,
      {
        occurrenceDate,
        type: SHIFT_SCHEDULE_EXCEPTION_TYPE.SKIP,
        reason,
      },
      user,
    );
  }

  async rescheduleOccurrence(
    id: string,
    dto: RescheduleShiftOccurrenceDto,
    user: AuthTokenPayload,
  ) {
    const schedule = await this.findOne(id, user);
    const orgId = user.org_id;
    if (!orgId) throw new BadRequestException('Organization required');

    const startTime = normalizeScheduleTimeValue(dto.startTime);
    const endTime = normalizeScheduleTimeValue(dto.endTime);
    this.validateTimeWindow(startTime, endTime);
    await this.validateSlots(schedule.clientId, dto.slots);

    const occurrenceDay = new Date(`${dto.occurrenceDate}T12:00:00`).getDay();
    const singleDayRecurrence = {
      frequency: 'WEEKLY' as const,
      interval: 1,
      daysOfWeek: [occurrenceDay],
      startDate: dto.occurrenceDate,
      endDate: dto.occurrenceDate,
    };

    await this.validateDspAvailabilityForSchedule(
      orgId,
      dto.slots,
      startTime,
      endTime,
      singleDayRecurrence,
    );

    const newWindow = resolveOccurrenceWindow(
      dto.occurrenceDate,
      startTime,
      endTime,
    );
    const newStartAt = newWindow.startAt;
    const newEndAt = newWindow.endAt;

    await this.exceptionRepo.delete({
      scheduleId: id,
      occurrenceDate: dto.occurrenceDate,
    });

    await this.exceptionRepo.save(
      this.exceptionRepo.create({
        scheduleId: id,
        occurrenceDate: dto.occurrenceDate,
        type: SHIFT_SCHEDULE_EXCEPTION_TYPE.RESCHEDULE,
        newStartAt,
        newEndAt,
        reason: dto.notes ?? null,
        createdBy: user.id,
      }),
    );

    const visits = await this.visitRepo.find({
      where: {
        scheduleId: id,
        occurrenceDate: dto.occurrenceDate,
        status: SHIFT_STATUS.SCHEDULED,
        deletedAt: IsNull(),
      },
    });

    for (const slot of dto.slots) {
      const visit = visits.find(
        (row) => row.scheduleSlotOrder === slot.slotOrder,
      );
      if (!visit) continue;

      await this.visitRepo.update(visit.id, {
        dspId: slot.dspId,
        scheduledStartAt: newStartAt,
        scheduledEndAt: newEndAt,
        ...(dto.notes !== undefined ? { notes: dto.notes ?? undefined } : {}),
      });
    }

    await this.materializer.materialize(id, { throughRecurrenceEnd: true });
    return this.findOne(id, user);
  }

  async cancelMultipleOccurrences(
    occurrences: CancelMultipleShiftOccurrenceItemDto[],
    user: AuthTokenPayload,
  ) {
    if (!occurrences.length) {
      throw new BadRequestException(
        'At least one shift occurrence is required',
      );
    }

    const grouped = new Map<
      string,
      { occurrenceDate: string; reason?: string }[]
    >();

    for (const occurrence of occurrences) {
      const key = `${occurrence.scheduleId}:${occurrence.occurrenceDate}`;
      if (
        grouped
          .get(occurrence.scheduleId)
          ?.some(
            (item) => `${occurrence.scheduleId}:${item.occurrenceDate}` === key,
          )
      ) {
        continue;
      }

      const scheduleOccurrences = grouped.get(occurrence.scheduleId) ?? [];
      scheduleOccurrences.push({
        occurrenceDate: occurrence.occurrenceDate,
        reason: occurrence.reason,
      });
      grouped.set(occurrence.scheduleId, scheduleOccurrences);
    }

    for (const [scheduleId, scheduleOccurrences] of grouped.entries()) {
      await this.findOne(scheduleId, user);
      for (const occurrence of scheduleOccurrences) {
        await this.exceptionRepo.delete({
          scheduleId,
          occurrenceDate: occurrence.occurrenceDate,
        });

        await this.exceptionRepo.save(
          this.exceptionRepo.create({
            scheduleId,
            occurrenceDate: occurrence.occurrenceDate,
            type: SHIFT_SCHEDULE_EXCEPTION_TYPE.SKIP,
            reason: occurrence.reason ?? null,
            createdBy: user.id,
          }),
        );
      }
      await this.materializer.materialize(scheduleId, {
        throughRecurrenceEnd: true,
      });
    }

    const cancelledCount = [...grouped.values()].reduce(
      (total, items) => total + items.length,
      0,
    );

    return {
      cancelledCount,
      scheduleCount: grouped.size,
    };
  }

  async addException(
    id: string,
    dto: CreateScheduleExceptionDto,
    user: AuthTokenPayload,
  ) {
    await this.findOne(id, user);
    if (
      dto.type === SHIFT_SCHEDULE_EXCEPTION_TYPE.RESCHEDULE &&
      (!dto.newStartAt || !dto.newEndAt)
    ) {
      throw new BadRequestException(
        'newStartAt and newEndAt required for RESCHEDULE',
      );
    }
    await this.exceptionRepo.delete({
      scheduleId: id,
      occurrenceDate: dto.occurrenceDate,
    });
    await this.exceptionRepo.save(
      this.exceptionRepo.create({
        scheduleId: id,
        occurrenceDate: dto.occurrenceDate,
        type: dto.type,
        newStartAt: dto.newStartAt ? new Date(dto.newStartAt) : null,
        newEndAt: dto.newEndAt ? new Date(dto.newEndAt) : null,
        reason: dto.reason ?? null,
        createdBy: user.id,
      }),
    );
    await this.materializer.materialize(id, { throughRecurrenceEnd: true });
    return this.findOne(id, user);
  }

  async removeException(
    id: string,
    occurrenceDate: string,
    user: AuthTokenPayload,
  ) {
    await this.findOne(id, user);
    await this.exceptionRepo.delete({ scheduleId: id, occurrenceDate });
    await this.materializer.materialize(id, { throughRecurrenceEnd: true });
    return this.findOne(id, user);
  }

  async getCalendar(query: CalendarQueryDto, user: AuthTokenPayload) {
    if (!query.clientId && !query.dspId) {
      throw new BadRequestException(
        'clientId or dspId is required for calendar queries',
      );
    }

    const qb = this.visitRepo
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .where('visit.orgId = :orgId', { orgId: requireOrgId(user) })
      .andWhere('visit.scheduleId IS NOT NULL')
      .andWhere('visit.occurrenceDate >= :start', { start: query.start })
      .andWhere('visit.occurrenceDate <= :end', { end: query.end })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status = :scheduledStatus', {
        scheduledStatus: SHIFT_STATUS.SCHEDULED,
      });

    if (query.dspId) {
      qb.andWhere('visit.dspId = :dspId', { dspId: query.dspId });
    }
    if (query.clientId) {
      qb.andWhere('visit.clientId = :clientId', { clientId: query.clientId });
    }

    const visits = await qb
      .orderBy('visit.occurrenceDate', 'ASC')
      .addOrderBy('visit.scheduleSlotOrder', 'ASC')
      .getMany();

    const groups = new Map<string, Visit[]>();
    for (const visit of visits) {
      const occurrenceDate = normalizeOccurrenceDate(visit.occurrenceDate);
      if (!occurrenceDate) continue;
      const key = `${visit.scheduleId}:${occurrenceDate}`;
      const list = groups.get(key) ?? [];
      list.push(visit);
      groups.set(key, list);
    }

    return [...groups.entries()].map(([key, slotVisits]) => {
      const first = slotVisits[0];
      const occurrenceDate =
        normalizeOccurrenceDate(first.occurrenceDate) ?? first.occurrenceDate;
      const clientName = first.patient
        ? `${first.patient.firstName ?? ''} ${first.patient.lastName ?? ''}`.trim()
        : 'Client';
      return {
        id: key,
        scheduleId: first.scheduleId,
        occurrenceDate,
        clientId: first.clientId,
        clientName,
        start: first.scheduledStartAt?.toISOString(),
        end: first.scheduledEndAt?.toISOString(),
        isTwoToOne: slotVisits.length > 1,
        slots: slotVisits.map((v) => ({
          visitId: v.id,
          dspId: v.dspId,
          dspName: v.dsp
            ? `${v.dsp.firstName ?? ''} ${v.dsp.lastName ?? ''}`.trim()
            : '',
          slotOrder: v.scheduleSlotOrder,
          status: v.status,
        })),
      };
    });
  }

  async validateSlots(
    clientId: string,
    slots: ScheduleSlotDto[],
  ): Promise<void> {
    const patient = await this.patientRepo.findOne({
      where: { id: clientId },
      select: ['id', 'allowTwoToOneCare'],
    });
    if (!patient) throw new NotFoundException('Client not found');

    const required = patient.allowTwoToOneCare ? 2 : 1;
    if (slots.length !== required) {
      throw new BadRequestException(
        patient.allowTwoToOneCare
          ? 'Two ordered DSP slots required for 2-to-1 care'
          : 'Exactly one DSP slot required',
      );
    }

    const orders = new Set(slots.map((s) => s.slotOrder));
    if (orders.size !== slots.length) {
      throw new BadRequestException('Duplicate slot orders');
    }

    const dspIds = new Set(slots.map((s) => s.dspId));
    if (dspIds.size !== slots.length) {
      throw new BadRequestException('Same DSP cannot fill both slots');
    }

    for (const slot of slots) {
      const assigned = await this.caregiverPatientRepo.findOne({
        where: { clientId, userId: slot.dspId, deletedAt: IsNull() },
      });
      if (!assigned) {
        throw new BadRequestException(`DSP is not assigned to this client`);
      }
    }
  }

  /**
   * MED-BUG-01: an end time earlier than the start time is an overnight shift
   * that ends the next day (22:00–06:00). Only identical times are rejected,
   * since they describe a zero-length shift.
   */
  private validateTimeWindow(startTime: string, endTime: string): void {
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const startMins = sh * 60 + sm;
    const endMins = eh * 60 + em;
    if (endMins === startMins) {
      throw new BadRequestException(
        'endTime must differ from startTime (an earlier endTime means the shift ends the next day)',
      );
    }
  }

  private async validateDspAvailabilityForSchedule(
    orgId: string,
    slots: ScheduleSlotDto[],
    startTime: string,
    endTime: string,
    recurrence: CreateShiftScheduleDto['recurrence'],
  ): Promise<void> {
    for (const slot of slots) {
      const dsp = await this.userRepo.findOne({
        where: { id: slot.dspId },
        select: ['id', 'firstName', 'lastName'],
      });
      const dspLabel = dsp
        ? `${dsp.firstName ?? ''} ${dsp.lastName ?? ''}`.trim() || 'DSP'
        : 'DSP';

      await this.dspAvailabilityService.validateScheduleForDsp(
        orgId,
        slot.dspId,
        startTime,
        endTime,
        recurrence,
        dspLabel,
      );
    }
  }

  private async computeSkippedExcludeDates(
    orgId: string,
    slots: ScheduleSlotDto[],
    recurrence: ShiftScheduleRecurrence,
  ): Promise<string[]> {
    const rangeStart = new Date(`${recurrence.startDate}T00:00:00`);
    const rangeEnd = new Date(`${recurrence.endDate}T23:59:59`);
    const allOccurrences = expandOccurrences(recurrence, rangeStart, rangeEnd);
    const excludeUnion = await this.collectDspExcludeDatesUnion(
      orgId,
      slots.map((slot) => slot.dspId),
    );

    return allOccurrences.filter((date) => excludeUnion.has(date)).sort();
  }

  private async collectDspExcludeDatesUnion(
    orgId: string,
    dspIds: string[],
  ): Promise<Set<string>> {
    const excludeSet = new Set<string>();
    const uniqueDspIds = [...new Set(dspIds.filter(Boolean))];

    for (const dspId of uniqueDspIds) {
      const availability =
        await this.dspAvailabilityService.getActiveAvailabilityForDsp(
          orgId,
          dspId,
        );
      for (const row of availability?.excludeDates ?? []) {
        const excludeDate = normalizeOccurrenceDate(row.excludeDate);
        if (excludeDate) {
          excludeSet.add(excludeDate);
        }
      }
    }

    return excludeSet;
  }
}
