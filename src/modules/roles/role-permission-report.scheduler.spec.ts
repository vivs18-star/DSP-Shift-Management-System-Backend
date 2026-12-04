import 'reflect-metadata';
import {
  RolePermissionReportScheduler,
  WEEKLY_PERMISSION_REPORT_CRON,
} from './role-permission-report.scheduler';

describe('RolePermissionReportScheduler schedule (LOW-BUG-02)', () => {
  it('runs on Sunday at midnight only', () => {
    const fields = WEEKLY_PERMISSION_REPORT_CRON.trim().split(/\s+/);
    // minute hour day-of-month month day-of-week
    expect(fields).toEqual(['0', '0', '*', '*', '0']);
  });

  it('registers the weekly handler with that expression', () => {
    const handler =
      RolePermissionReportScheduler.prototype.handleWeeklyPermissionReportCron;
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler) as
      | { cronTime?: string }
      | undefined;
    expect(options?.cronTime).toBe(WEEKLY_PERMISSION_REPORT_CRON);
  });
});
