import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ActionItemService } from './action-item.service';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { ACTIVITY_LOGS } from '@common/constants';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';

@Injectable()
export class CarePlanRenewalService {
  private readonly logger = new Logger(CarePlanRenewalService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly actionItemService: ActionItemService,
    private readonly activityLogger: ActivityLogsService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async runScheduledRenewalChecksCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.CARE_PLAN_RENEWALS,
      () => this.runScheduledRenewalChecks(),
    );
  }

  async runScheduledRenewalChecks(): Promise<void> {
    const now = new Date();
    const orgs = await this.organizationRepository.find({
      where: { carePlanRenewalEnabled: true },
      select: [
        'id',
        'carePlanRenewalDays',
        'carePlanRenewalCheckTime',
        'carePlanRenewalEnabled',
      ],
    });

    for (const org of orgs) {
      const checkTime = org.carePlanRenewalCheckTime?.trim();
      const renewalDays = org.carePlanRenewalDays;
      if (!checkTime || !renewalDays || renewalDays <= 0) continue;
      if (!this.isSameMinute(checkTime, now)) continue;

      try {
        const { createdCount } =
          await this.actionItemService.evaluateCarePlanRenewalTasks(
            org.id,
            renewalDays,
          );

        await this.activityLogger.success(
          ACTIVITY_LOGS.CARE_PLAN_RENEWAL_SCAN,
          {
            orgId: org.id,
            resource: 'CarePlanRenewal',
            description: `Care plan renewal scan completed: ${createdCount} task(s) created`,
          },
        );

        this.logger.log(
          `Care plan renewal scan for org ${org.id}: ${createdCount} task(s) created`,
        );
      } catch (error) {
        this.logger.error(
          `Care plan renewal scan failed for org ${org.id}`,
          error instanceof Error ? error.stack : String(error),
        );
        await this.activityLogger.failure(
          ACTIVITY_LOGS.CARE_PLAN_RENEWAL_SCAN,
          {
            orgId: org.id,
            resource: 'CarePlanRenewal',
            description: `Care plan renewal scan failed for org ${org.id}`,
          },
        );
      }
    }
  }

  private isSameMinute(timeOfDay: string, date: Date): boolean {
    const target = this.parseTimeToMinutes(timeOfDay);
    if (target === null) return false;
    return date.getHours() * 60 + date.getMinutes() === target;
  }

  private parseTimeToMinutes(value: string): number | null {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }
}
