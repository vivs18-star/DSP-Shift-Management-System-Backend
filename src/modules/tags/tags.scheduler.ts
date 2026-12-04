import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { TagsService } from './tags.service';

@Injectable()
export class TagsSchedulerService {
  private readonly logger = new Logger(TagsSchedulerService.name);

  constructor(
    private readonly tagsService: TagsService,
    private readonly dataSource: DataSource,
  ) {}

  /** Every 15 minutes at second 0. */
  @Cron('0 */15 * * * *')
  async purgeExpiredTagAssignmentsCron(): Promise<void> {
    await withAdvisoryLock(this.dataSource, ADVISORY_LOCK_KEYS.TAG_PURGE, () =>
      this.purgeExpiredTagAssignments(),
    );
  }

  async purgeExpiredTagAssignments(): Promise<void> {
    const startedAt = Date.now();
    this.logger.log(
      'purgeExpiredTagAssignments cron started (schedule: every 15 minutes)',
    );

    try {
      const removedCount = await this.tagsService.purgeExpiredAssignments();
      const durationMs = Date.now() - startedAt;

      this.logger.log(
        `purgeExpiredTagAssignments cron finished in ${durationMs}ms — removed ${removedCount} expired tag assignment(s)`,
      );
    } catch (e) {
      const durationMs = Date.now() - startedAt;
      this.logger.error(
        `purgeExpiredTagAssignments cron failed after ${durationMs}ms`,
        e instanceof Error ? e.stack : String(e),
      );
    }
  }
}
