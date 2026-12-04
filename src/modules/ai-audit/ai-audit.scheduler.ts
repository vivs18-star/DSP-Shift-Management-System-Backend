import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { AppLogger } from '@common/logger/app.logger';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import {
  AI_AUDIT_MONTHLY_CRON,
  AI_AUDIT_WEEKLY_CRON,
  AiAuditPeriodType,
  isAiAuditSchedulerEnabled,
} from './ai-audit.constants';
import { AiAuditService } from './ai-audit.service';

/**
 * Weekly (Monday 06:00) and monthly (1st, 06:00) AI accuracy audits, in
 * server-local time. The advisory lock keeps a second container from running
 * the same tick, and the unique (org, period) run row keeps a period from
 * being audited twice. Set AI_AUDIT_ENABLED=false to turn both off.
 */
@Injectable()
export class AiAuditScheduler {
  constructor(
    private readonly auditService: AiAuditService,
    private readonly logger: AppLogger,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(AI_AUDIT_WEEKLY_CRON, { name: 'ai-audit-weekly' })
  async handleWeeklyAuditCron(): Promise<void> {
    await this.runLocked(
      AiAuditPeriodType.WEEKLY,
      ADVISORY_LOCK_KEYS.AI_AUDIT_WEEKLY,
    );
  }

  @Cron(AI_AUDIT_MONTHLY_CRON, { name: 'ai-audit-monthly' })
  async handleMonthlyAuditCron(): Promise<void> {
    await this.runLocked(
      AiAuditPeriodType.MONTHLY,
      ADVISORY_LOCK_KEYS.AI_AUDIT_MONTHLY,
    );
  }

  private async runLocked(
    periodType: AiAuditPeriodType,
    lockKey: number,
  ): Promise<void> {
    if (!isAiAuditSchedulerEnabled()) return;
    try {
      await withAdvisoryLock(this.dataSource, lockKey, () =>
        this.auditService.runScheduledAudits(periodType),
      );
    } catch (error) {
      this.logger.error(`Scheduled AI audit (${periodType}) failed`, error);
    }
  }
}
