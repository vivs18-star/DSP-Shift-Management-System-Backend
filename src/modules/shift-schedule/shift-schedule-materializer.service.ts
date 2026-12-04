import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import { DspAvailabilityService } from '@modules/dsp-availability/dsp-availability.service';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftSchedule } from './entities/shift-schedule.entity';
import { ShiftScheduleException } from './entities/shift-schedule-exception.entity';
import { ShiftScheduleSlot } from './entities/shift-schedule-slot.entity';
import {
  SHIFT_SCHEDULE_EXCEPTION_TYPE,
  SHIFT_SCHEDULE_STATUS,
} from './shift-schedule.types';
import {
  expandOccurrences,
  resolveOccurrenceWindow,
} from './utils/occurrence-expander.util';
import { normalizeOccurrenceDate } from './utils/occurrence-date.util';

const MATERIALIZATION_HORIZON_WEEKS = 8;
const MAX_MATERIALIZE_DAYS = 366;

export type MaterializeOptions = {
  horizonWeeks?: number;
  /** When true, materialize through recurrence.endDate (capped at 1 year). */
  throughRecurrenceEnd?: boolean;
};

export type MaterializeResult = {
  created: number;
  updated: number;
  occurrenceCount: number;
};

@Injectable()
export class ShiftScheduleMaterializerService {
  constructor(
    @InjectRepository(ShiftSchedule)
    private readonly scheduleRepo: Repository<ShiftSchedule>,
    @InjectRepository(ShiftScheduleException)
    private readonly exceptionRepo: Repository<ShiftScheduleException>,
    @InjectRepository(ShiftScheduleSlot)
    private readonly slotRepo: Repository<ShiftScheduleSlot>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    private readonly dspAvailabilityService: DspAvailabilityService,
  ) {}

  async materialize(
    scheduleId: string,
    options: MaterializeOptions = {},
  ): Promise<MaterializeResult> {
    const horizonWeeks = options.horizonWeeks ?? MATERIALIZATION_HORIZON_WEEKS;
    const throughRecurrenceEnd = options.throughRecurrenceEnd ?? false;

    const schedule = await this.scheduleRepo.findOne({
      where: { id: scheduleId },
      relations: ['slots', 'slots.dsp'],
    });
    if (!schedule || schedule.status !== SHIFT_SCHEDULE_STATUS.ACTIVE) {
      return { created: 0, updated: 0, occurrenceCount: 0 };
    }

    if (!schedule.slots?.length) {
      schedule.slots = await this.slotRepo.find({
        where: { scheduleId: schedule.id },
        relations: ['dsp'],
      });
    }
    if (!schedule.slots?.length) {
      return { created: 0, updated: 0, occurrenceCount: 0 };
    }

    const exceptions = await this.exceptionRepo.find({
      where: { scheduleId },
    });
    const skipSet = new Set<string>(
      exceptions
        .filter((e) => e.type === SHIFT_SCHEDULE_EXCEPTION_TYPE.SKIP)
        .map((e) => normalizeOccurrenceDate(e.occurrenceDate))
        .filter((date): date is string => Boolean(date)),
    );
    const rescheduleByDate = new Map(
      exceptions
        .filter((e) => e.type === SHIFT_SCHEDULE_EXCEPTION_TYPE.RESCHEDULE)
        .map((e) => {
          const dateKey = normalizeOccurrenceDate(e.occurrenceDate);
          return dateKey ? ([dateKey, e] as const) : null;
        })
        .filter((entry): entry is [string, (typeof exceptions)[number]] =>
          Boolean(entry),
        ),
    );

    // MED-BUG-11: a DSP's day off applies to that DSP's slot only. In a 2:1
    // series, DSP 2's exclude date must not cancel DSP 1's visit.
    const slotExcludeDates = await this.collectSlotExcludeDates(
      schedule.orgId,
      schedule.slots ?? [],
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const rollingHorizonEnd = new Date(today);
    rollingHorizonEnd.setDate(rollingHorizonEnd.getDate() + horizonWeeks * 7);

    const maxMaterializeEnd = new Date(today);
    maxMaterializeEnd.setDate(
      maxMaterializeEnd.getDate() + MAX_MATERIALIZE_DAYS,
    );

    const recurrenceEnd = this.parseIsoDate(schedule.recurrence.endDate);
    const materializeTo = throughRecurrenceEnd
      ? recurrenceEnd.getTime() > maxMaterializeEnd.getTime()
        ? maxMaterializeEnd
        : recurrenceEnd
      : recurrenceEnd.getTime() < rollingHorizonEnd.getTime()
        ? recurrenceEnd
        : rollingHorizonEnd;

    const occurrenceDates = expandOccurrences(
      schedule.recurrence,
      today,
      materializeTo,
      skipSet,
    );

    const startTime = this.normalizeTime(schedule.startTime);
    const endTime = this.normalizeTime(schedule.endTime);
    let created = 0;
    let updated = 0;

    for (const occurrenceDate of occurrenceDates) {
      const reschedule = rescheduleByDate.get(occurrenceDate);
      // MED-BUG-01: an end time before the start time ends the next day.
      const window = resolveOccurrenceWindow(
        occurrenceDate,
        startTime,
        endTime,
      );
      const scheduledStartAt = reschedule?.newStartAt
        ? new Date(reschedule.newStartAt)
        : window.startAt;
      const scheduledEndAt = reschedule?.newEndAt
        ? new Date(reschedule.newEndAt)
        : window.endAt;

      for (const slot of schedule.slots) {
        if (slotExcludeDates.get(slot.slotOrder)?.has(occurrenceDate)) {
          await this.cancelScheduledSlotVisit(
            schedule.id,
            occurrenceDate,
            slot.slotOrder,
          );
          continue;
        }
        const exists = await this.visitRepo.findOne({
          where: {
            scheduleId: schedule.id,
            occurrenceDate,
            scheduleSlotOrder: slot.slotOrder,
            deletedAt: IsNull(),
          },
        });
        if (exists) {
          if (
            exists.status === SHIFT_STATUS.SCHEDULED ||
            exists.status === SHIFT_STATUS.CANCELLED
          ) {
            await this.visitRepo.update(exists.id, {
              status: SHIFT_STATUS.SCHEDULED,
              scheduledStartAt,
              scheduledEndAt,
              dspId: slot.dspId,
              ...(schedule.serviceType
                ? { serviceType: schedule.serviceType }
                : {}),
              ...(schedule.notes ? { notes: schedule.notes } : {}),
            });
            updated += 1;
          }
          continue;
        }

        const visit = this.visitRepo.create({
          orgId: schedule.orgId,
          clientId: schedule.clientId,
          dspId: slot.dspId,
          scheduleId: schedule.id,
          occurrenceDate,
          scheduleSlotOrder: slot.slotOrder,
          status: SHIFT_STATUS.SCHEDULED,
          draft: false,
          scheduledStartAt,
          scheduledEndAt,
          dateOfService: occurrenceDate as unknown as Date,
          serviceType: schedule.serviceType ?? undefined,
          notes: schedule.notes ?? undefined,
          createdBy: schedule.createdBy ?? undefined,
          updatedBy: schedule.createdBy ?? undefined,
          hoursSubtracted: false,
        });
        await this.visitRepo.save(visit);
        created += 1;
      }
    }

    await this.cancelSkippedFutureVisits(scheduleId, skipSet);
    await this.cancelBeyondEndDate(schedule);
    await this.cancelOrphanedFutureVisits(
      schedule,
      new Set(occurrenceDates),
      this.formatDate(today),
    );

    return {
      created,
      updated,
      occurrenceCount: occurrenceDates.length,
    };
  }

  async cancelFutureScheduled(scheduleId: string): Promise<void> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    await this.visitRepo
      .createQueryBuilder()
      .update(Visit)
      .set({ status: SHIFT_STATUS.CANCELLED })
      .where('schedule_id = :scheduleId', { scheduleId })
      .andWhere('status = :status', { status: SHIFT_STATUS.SCHEDULED })
      .andWhere('occurrence_date >= :today', {
        today: this.formatDate(today),
      })
      .execute();
  }

  private async cancelSkippedFutureVisits(
    scheduleId: string,
    skipSet: Set<string>,
  ): Promise<void> {
    if (!skipSet.size) return;
    await this.visitRepo
      .createQueryBuilder()
      .update(Visit)
      .set({ status: SHIFT_STATUS.CANCELLED })
      .where('schedule_id = :scheduleId', { scheduleId })
      .andWhere('status = :status', { status: SHIFT_STATUS.SCHEDULED })
      .andWhere('occurrence_date IN (:...dates)', { dates: [...skipSet] })
      .execute();
  }

  private async cancelBeyondEndDate(schedule: ShiftSchedule): Promise<void> {
    const endDate = schedule.recurrence.endDate;
    await this.visitRepo
      .createQueryBuilder()
      .update(Visit)
      .set({ status: SHIFT_STATUS.CANCELLED })
      .where('schedule_id = :scheduleId', { scheduleId: schedule.id })
      .andWhere('status = :status', { status: SHIFT_STATUS.SCHEDULED })
      .andWhere('occurrence_date > :endDate', { endDate })
      .execute();
  }

  /** Cancel scheduled visits that no longer match the recurrence or slot layout. */
  private async cancelOrphanedFutureVisits(
    schedule: ShiftSchedule,
    validOccurrenceDates: Set<string>,
    fromDate: string,
  ): Promise<void> {
    const validSlotOrders = new Set(
      (schedule.slots ?? []).map((slot) => slot.slotOrder),
    );

    const visits = await this.visitRepo.find({
      where: {
        scheduleId: schedule.id,
        status: SHIFT_STATUS.SCHEDULED,
        deletedAt: IsNull(),
      },
    });

    for (const visit of visits) {
      const occurrenceDate = normalizeOccurrenceDate(visit.occurrenceDate);
      if (!occurrenceDate || occurrenceDate < fromDate) continue;

      const isOrphanDate = !validOccurrenceDates.has(occurrenceDate);
      const isRemovedSlot = !validSlotOrders.has(visit.scheduleSlotOrder ?? 0);

      if (isOrphanDate || isRemovedSlot) {
        await this.visitRepo.update(visit.id, {
          status: SHIFT_STATUS.CANCELLED,
        });
      }
    }
  }

  /** MED-BUG-11: cancel one slot's generated visit for a date that DSP has off. */
  private async cancelScheduledSlotVisit(
    scheduleId: string,
    occurrenceDate: string,
    slotOrder: number,
  ): Promise<void> {
    await this.visitRepo
      .createQueryBuilder()
      .update(Visit)
      .set({ status: SHIFT_STATUS.CANCELLED })
      .where('schedule_id = :scheduleId', { scheduleId })
      .andWhere('status = :status', { status: SHIFT_STATUS.SCHEDULED })
      .andWhere('occurrence_date = :occurrenceDate', { occurrenceDate })
      .andWhere('schedule_slot_order = :slotOrder', { slotOrder })
      .execute();
  }

  /**
   * MED-BUG-11: exclude dates keyed by slot order, so each DSP's days off
   * only affect the slot that DSP fills.
   */
  private async collectSlotExcludeDates(
    orgId: string,
    slots: Array<Pick<ShiftScheduleSlot, 'dspId' | 'slotOrder'>>,
  ): Promise<Map<number, Set<string>>> {
    const byDsp = new Map<string, Set<string>>();
    const bySlot = new Map<number, Set<string>>();

    for (const slot of slots) {
      if (!slot.dspId) continue;
      let excludeSet = byDsp.get(slot.dspId);
      if (!excludeSet) {
        excludeSet = new Set<string>();
        const availability =
          await this.dspAvailabilityService.getActiveAvailabilityForDsp(
            orgId,
            slot.dspId,
          );
        for (const row of availability?.excludeDates ?? []) {
          const excludeDate = normalizeOccurrenceDate(row.excludeDate);
          if (excludeDate) {
            excludeSet.add(excludeDate);
          }
        }
        byDsp.set(slot.dspId, excludeSet);
      }
      bySlot.set(slot.slotOrder, excludeSet);
    }

    return bySlot;
  }

  private normalizeTime(value: string): string {
    const parts = value.split(':');
    return `${parts[0]}:${parts[1]}`;
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private parseIsoDate(value: string): Date {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
}
