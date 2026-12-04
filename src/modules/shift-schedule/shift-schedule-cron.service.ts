import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ShiftSchedule } from './entities/shift-schedule.entity';
import { ShiftScheduleMaterializerService } from './shift-schedule-materializer.service';
import { SHIFT_SCHEDULE_STATUS } from './shift-schedule.types';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';

@Injectable()
export class ShiftScheduleCronService {
  private readonly logger = new Logger(ShiftScheduleCronService.name);

  constructor(
    @InjectRepository(ShiftSchedule)
    private readonly scheduleRepo: Repository<ShiftSchedule>,
    private readonly materializer: ShiftScheduleMaterializerService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron('0 2 * * *')
  async rollForwardMaterializationCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.SHIFT_SCHEDULE_ROLL_FORWARD,
      () => this.rollForwardMaterialization(),
    );
  }

  async rollForwardMaterialization(): Promise<void> {
    const active = await this.scheduleRepo.find({
      where: { status: SHIFT_SCHEDULE_STATUS.ACTIVE },
      select: ['id'],
    });
    for (const schedule of active) {
      try {
        await this.materializer.materialize(schedule.id);
      } catch (err) {
        this.logger.error(
          `Failed to materialize schedule ${schedule.id}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }
  }
}
