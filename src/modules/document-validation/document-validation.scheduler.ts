import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { DocumentValidationService } from './document-validation.service';

/** Sundays at 02:00 UTC. */
export const DOCUMENT_VALIDATION_BOT_CRON = '0 2 * * 0';
/** First of the month at 03:00 UTC. */
export const DOCUMENT_VALIDATION_AI_AUDIT_CRON = '0 3 1 * *';

@Injectable()
export class DocumentValidationScheduler {
  constructor(
    private readonly documentValidationService: DocumentValidationService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(DOCUMENT_VALIDATION_BOT_CRON, { timeZone: 'UTC' })
  async weeklyBotCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.DOCUMENT_VALIDATION_BOT,
      () => this.documentValidationService.runWeeklyBotForAllOrgs(),
    );
  }

  @Cron(DOCUMENT_VALIDATION_AI_AUDIT_CRON, { timeZone: 'UTC' })
  async monthlyAiAuditCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.DOCUMENT_VALIDATION_AI_AUDIT,
      () => this.documentValidationService.runMonthlyAiAuditForAllOrgs(),
    );
  }
}
