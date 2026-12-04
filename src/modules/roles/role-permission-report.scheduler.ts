import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, MoreThanOrEqual, Repository } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { RolePermissionHistory } from './entities/role-permission-history.entity';
import { RoleNotificationEmail } from './entities/role-notification-email.entity';
import { MailService } from '@shared/mail/mail.service';
import { AppLogger } from '@common/logger/app.logger';

/**
 * Sunday 00:00 only. `CronExpression.EVERY_WEEKEND` fires on both Saturday and
 * Sunday, which sent the report twice a week. Only the scheduler-owner worker
 * registers crons (see isSchedulerOwner) and the advisory lock keeps a second
 * container out, so this runs once per week.
 */
export const WEEKLY_PERMISSION_REPORT_CRON = '0 0 * * 0';

@Injectable()
export class RolePermissionReportScheduler {
  constructor(
    @InjectRepository(RolePermissionHistory)
    private readonly historyRepository: Repository<RolePermissionHistory>,
    @InjectRepository(RoleNotificationEmail)
    private readonly notificationEmailRepository: Repository<RoleNotificationEmail>,
    private readonly mailService: MailService,
    private readonly logger: AppLogger,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Runs every Sunday at midnight (00:00).
   *
   * The report is platform-wide on purpose: role permissions and the
   * notification-email recipients are not org-scoped, so every change across
   * the platform goes to the configured (platform) recipients.
   */
  @Cron(WEEKLY_PERMISSION_REPORT_CRON)
  async handleWeeklyPermissionReportCron() {
    this.logger.log(
      '⏰ Starting scheduled weekly role permission audit report...',
    );
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.WEEKLY_PERMISSION_REPORT,
      async () => {
        await this.generateAndSendWeeklyReport();
      },
    );
  }

  /**
   * Compiles the audit changes in the last 7 days and delivers the email report.
   */
  async generateAndSendWeeklyReport(): Promise<boolean> {
    try {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

      // 1. Fetch audit logs in the last 7 days
      const historyLogs = await this.historyRepository.find({
        where: {
          createdAt: MoreThanOrEqual(sevenDaysAgo),
        },
        relations: ['role'],
        order: {
          createdAt: 'ASC',
        },
      });

      // 2. Fetch all active notification email recipients
      const recipients = await this.notificationEmailRepository.find({
        where: { isActive: true },
      });

      if (recipients.length === 0) {
        this.logger.warn(
          '⚠️ No active notification emails configured. Report skipped.',
        );
        return false;
      }

      // 3. Map database records to the nested roleChanges structure for Handlebars
      const roleChanges = this.compileRoleChanges(historyLogs);

      // 4. Send report to each active recipient
      const startDateStr = sevenDaysAgo.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      const endDateStr = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

      for (const recipient of recipients) {
        await this.mailService.sendWeeklyRolePermissionAuditMail(
          recipient.email,
          recipient.name,
          roleChanges,
          startDateStr,
          endDateStr,
        );
      }

      this.logger.log(
        ` Weekly audit report sent to ${recipients.length} recipients.`,
      );
      return true;
    } catch (err) {
      this.logger.error(
        '❌ Failed to compile and send weekly role permission report:',
        err,
      );
      return false;
    }
  }

  /**
   * Group flat history entries by Role and Module for the handlebar templates.
   */
  private compileRoleChanges(logs: RolePermissionHistory[]) {
    const roleMap = new Map<
      string,
      Map<
        string,
        Array<{
          permissionType: string;
          before: string;
          after: string;
          beforeAllowed: boolean;
          afterAllowed: boolean;
        }>
      >
    >();
    const roleNameById = new Map<string, string>();

    // Unified record of mapping module keys to display names and sorting orders
    const moduleOrderAndName: Record<string, { name: string; order: number }> =
      {
        DASHBOARD: { name: 'Dashboard', order: 1 },
        CLIENTS: { name: 'Clients', order: 2 },
        CLIENT_HOURS: { name: 'Client Available Hours', order: 3 },
        CARE_COORDINATORS: { name: 'Care Coordinators', order: 4 },
        DSP_MANAGEMENT: { name: 'DSPs', order: 5 },
        USERS: { name: 'Users', order: 6 },
        GROUPS: { name: 'Groups', order: 7 },
        WORK: { name: 'Work', order: 8 },
        MESSAGES: { name: 'Messages', order: 9 },
        ALERTS: { name: 'Alerts', order: 10 },
        EMAIL_ALERTS: { name: 'Email Alert System', order: 11 },
        FILES: { name: 'Files', order: 12 },
        WORKFLOWS: { name: 'Workflows', order: 13 },
        REPORTS: { name: 'Reports', order: 14 },
        AUDIT_LOGS: { name: 'Audit Logs', order: 15 },
        SETTINGS: { name: 'Settings', order: 16 },
      };

    // Mapping type keys to display names
    const permissionTypeNames: Record<string, string> = {
      canView: 'View',
      canCreate: 'Create',
      canEdit: 'Edit',
      canDelete: 'Delete',
    };

    // Collapse duplicate permission changes chronologically to only show the latest change per permission type
    const groupedLogs = new Map<string, RolePermissionHistory[]>();
    for (const log of logs) {
      const key = `${log.roleId}_${log.module}_${log.permissionType}`;
      if (!groupedLogs.has(key)) {
        groupedLogs.set(key, []);
      }
      groupedLogs.get(key)!.push(log);
    }

    const collapsedLogs: RolePermissionHistory[] = [];
    for (const logGroup of groupedLogs.values()) {
      // Sort chronologically by created_at
      logGroup.sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );

      const earliestLog = logGroup[0];
      const latestLog = logGroup[logGroup.length - 1];

      const beforeValue = earliestLog.beforeValue;
      const afterValue = latestLog.afterValue;

      // Only report if there is an actual net change at the end of the weekly interval
      if (beforeValue !== afterValue) {
        collapsedLogs.push({
          ...latestLog,
          beforeValue,
          afterValue,
        });
      }
    }

    for (const log of collapsedLogs) {
      const rId = log.roleId;
      const rName = log.role?.name || 'Unknown Role';
      roleNameById.set(rId, rName);

      if (!roleMap.has(rId)) {
        roleMap.set(rId, new Map());
      }
      const moduleMap = roleMap.get(rId)!;

      if (!moduleMap.has(log.module)) {
        moduleMap.set(log.module, []);
      }
      const changesList = moduleMap.get(log.module)!;

      changesList.push({
        permissionType:
          permissionTypeNames[log.permissionType] || log.permissionType,
        before: log.beforeValue ? 'Allowed' : 'Denied',
        after: log.afterValue ? 'Allowed' : 'Denied',
        beforeAllowed: log.beforeValue,
        afterAllowed: log.afterValue,
      });
    }

    const compiledRoleChanges: Array<{
      roleName: string;
      modules: Array<{
        moduleKey?: string;
        moduleName: string;
        permissionChanges: Array<{
          permissionType: string;
          before: string;
          after: string;
          beforeAllowed: boolean;
          afterAllowed: boolean;
        }>;
      }>;
    }> = [];

    for (const [roleId, moduleMap] of roleMap.entries()) {
      const roleName = roleNameById.get(roleId) || 'Unknown Role';
      const modules: Array<{
        moduleKey?: string;
        moduleName: string;
        permissionChanges: Array<{
          permissionType: string;
          before: string;
          after: string;
          beforeAllowed: boolean;
          afterAllowed: boolean;
        }>;
      }> = [];

      for (const [moduleKey, permissionChanges] of moduleMap.entries()) {
        modules.push({
          moduleKey,
          moduleName: moduleOrderAndName[moduleKey]?.name || moduleKey,
          permissionChanges,
        });
      }

      // Sort modules by the prescribed order in moduleOrderAndName
      modules.sort((a, b) => {
        const orderA = moduleOrderAndName[a.moduleKey || '']?.order ?? 999;
        const orderB = moduleOrderAndName[b.moduleKey || '']?.order ?? 999;
        return orderA - orderB;
      });

      compiledRoleChanges.push({
        roleName,
        modules,
      });
    }

    return compiledRoleChanges;
  }
}
