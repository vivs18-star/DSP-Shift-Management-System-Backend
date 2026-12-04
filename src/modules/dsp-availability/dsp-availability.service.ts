import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Roles } from '@common/constants';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthTokenPayload } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import { User } from '@modules/user/entities/user.entity';
import type { ShiftScheduleRecurrence } from '@modules/shift-schedule/shift-schedule.types';
import { UpsertDspAvailabilityDto } from './dto/dsp-availability.dto';
import { DspAvailabilityDay } from './entities/dsp-availability-day.entity';
import { DspAvailabilityInterval } from './entities/dsp-availability-interval.entity';
import { DspAvailabilityExcludeDate } from './entities/dsp-availability-exclude-date.entity';
import { DspAvailability } from './entities/dsp-availability.entity';
import { DSP_AVAILABILITY_STATUS } from './dsp-availability.types';
import {
  resolveAvailabilityDateRange,
  sanitizeAvailabilityDays,
  sanitizeExcludeDates,
  validateExcludeDates,
  validateWeeklyDays,
} from './utils/availability-validation.util';
import { validateScheduleRecurrenceAgainstAvailability } from './utils/availability-check.util';

@Injectable()
export class DspAvailabilityService {
  constructor(
    @InjectRepository(DspAvailability)
    private readonly availabilityRepo: Repository<DspAvailability>,
    @InjectRepository(DspAvailabilityDay)
    private readonly dayRepo: Repository<DspAvailabilityDay>,
    @InjectRepository(DspAvailabilityInterval)
    private readonly intervalRepo: Repository<DspAvailabilityInterval>,
    @InjectRepository(DspAvailabilityExcludeDate)
    private readonly excludeDateRepo: Repository<DspAvailabilityExcludeDate>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async upsert(dto: UpsertDspAvailabilityDto, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) throw new BadRequestException('Organization required');

    const roleSlug = (user.role ?? '').trim().toUpperCase();
    let dspId: string | undefined;
    if (roleSlug === (Roles.DSP as string)) {
      if (!user.id) {
        throw new BadRequestException('Authenticated DSP id is required');
      }
      if (dto.dspId && dto.dspId !== user.id) {
        throw new ForbiddenException('Cannot update another DSP availability');
      }
      dspId = user.id;
    } else {
      dspId = dto.dspId?.trim();
      if (!dspId) {
        throw new BadRequestException('dspId is required');
      }
    }

    const dsp = await this.userRepo.findOne({
      where: { id: dspId },
      select: ['id'],
    });
    if (!dsp) throw new NotFoundException('DSP not found');

    const sanitizedDays = sanitizeAvailabilityDays(dto.days);
    validateWeeklyDays(sanitizedDays);
    const dateRange = resolveAvailabilityDateRange(dto);
    const sanitizedExcludeDates = sanitizeExcludeDates(dto.excludeDates);
    const activeWeekdays = new Set(
      sanitizedDays.filter((day) => day.isActive).map((day) => day.dayOfWeek),
    );
    validateExcludeDates(
      sanitizedExcludeDates,
      dateRange?.startDate ?? null,
      dateRange?.endDate ?? null,
      activeWeekdays,
    );

    const persistedRange = {
      startDate: dateRange?.startDate ?? null,
      endDate: dateRange?.endDate ?? null,
    };

    const existing = await this.availabilityRepo.findOne({
      where: { orgId, dspId },
    });

    if (existing) {
      await this.intervalRepo
        .createQueryBuilder()
        .delete()
        .where(
          'day_id IN (SELECT id FROM dsp_availability_days WHERE availability_id = :availabilityId)',
          { availabilityId: existing.id },
        )
        .execute();
      await this.dayRepo.delete({ availabilityId: existing.id });
      await this.excludeDateRepo.delete({ availabilityId: existing.id });

      await this.availabilityRepo.update(existing.id, {
        startDate: persistedRange.startDate,
        endDate: persistedRange.endDate,
        status: DSP_AVAILABILITY_STATUS.ACTIVE,
      });

      await this.saveDays(existing.id, sanitizedDays);
      await this.saveExcludeDates(existing.id, sanitizedExcludeDates);
      return this.findByDspId(dspId, user);
    }

    const created = await this.availabilityRepo.save(
      this.availabilityRepo.create({
        orgId,
        dspId,
        startDate: persistedRange.startDate,
        endDate: persistedRange.endDate,
        status: DSP_AVAILABILITY_STATUS.ACTIVE,
        createdBy: user.id,
      }),
    );

    await this.saveDays(created.id, sanitizedDays);
    await this.saveExcludeDates(created.id, sanitizedExcludeDates);
    return this.findByDspId(dspId, user);
  }

  async findByDspId(dspId: string, user: AuthTokenPayload) {
    return this.availabilityRepo.findOne({
      where: { dspId, orgId: requireOrgId(user) },
      relations: ['days', 'days.intervals', 'excludeDates', 'dsp'],
      order: {
        days: { dayOfWeek: 'ASC' },
        excludeDates: { excludeDate: 'ASC' },
      },
    });
  }

  async getActiveAvailabilityForDsp(
    orgId: string,
    dspId: string,
  ): Promise<DspAvailability | null> {
    return this.availabilityRepo.findOne({
      where: {
        orgId,
        dspId,
        status: DSP_AVAILABILITY_STATUS.ACTIVE,
      },
      relations: ['days', 'days.intervals', 'excludeDates'],
    });
  }

  async getConfiguredDspIds(orgId: string): Promise<string[]> {
    const rows = await this.availabilityRepo.find({
      where: { orgId, status: DSP_AVAILABILITY_STATUS.ACTIVE },
      select: ['dspId'],
    });
    return rows.map((row) => row.dspId);
  }

  async validateScheduleForDsp(
    orgId: string,
    dspId: string,
    startTime: string,
    endTime: string,
    recurrence: ShiftScheduleRecurrence,
    dspLabel?: string,
  ): Promise<void> {
    const availability = await this.getActiveAvailabilityForDsp(orgId, dspId);
    validateScheduleRecurrenceAgainstAvailability(
      availability,
      recurrence,
      startTime,
      endTime,
      dspLabel,
    );
  }

  private async saveDays(
    availabilityId: string,
    days: UpsertDspAvailabilityDto['days'],
  ) {
    for (const day of days) {
      const savedDay = await this.dayRepo.save(
        this.dayRepo.create({
          availabilityId,
          dayOfWeek: day.dayOfWeek,
          isActive: day.isActive,
        }),
      );

      if (day.isActive && day.intervals?.length) {
        await this.intervalRepo.save(
          day.intervals.map((interval) =>
            this.intervalRepo.create({
              dayId: savedDay.id,
              startTime: interval.startTime,
              endTime: interval.endTime,
            }),
          ),
        );
      }
    }
  }

  private async saveExcludeDates(
    availabilityId: string,
    excludeDates: string[],
  ) {
    if (!excludeDates.length) return;

    await this.excludeDateRepo.save(
      excludeDates.map((excludeDate) =>
        this.excludeDateRepo.create({
          availabilityId,
          excludeDate,
        }),
      ),
    );
  }
}
