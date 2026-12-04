import { RbacModule } from '@common/constants';

export enum AdminDashboardWidgetSpan {
  FULL = 'full',
  HALF = 'half',
}

export enum AdminDashboardWidgetKey {
  STATS_OVERVIEW = 'STATS_OVERVIEW',
  QUICK_ACTIONS = 'QUICK_ACTIONS',
  ANNOUNCEMENTS = 'ANNOUNCEMENTS',
  MY_ACTIONS = 'MY_ACTIONS',
  PENDING_HOURS = 'PENDING_HOURS',
  BILLING_SNAPSHOT = 'BILLING_SNAPSHOT',
  REPORTS_STATS = 'REPORTS_STATS',
  SAVED_REPORT_SUMMARIES = 'SAVED_REPORT_SUMMARIES',
  SUPPORT_TICKETS = 'SUPPORT_TICKETS',
  RECENT_VISITS = 'RECENT_VISITS',
  UPCOMING_EVENTS = 'UPCOMING_EVENTS',
  AI_ASSIST_SUMMARY = 'AI_ASSIST_SUMMARY',
  UNREAD_MESSAGES = 'UNREAD_MESSAGES',
  EMAIL_ALERTS = 'EMAIL_ALERTS',
}

export type AdminDashboardWidgetDefinition = {
  key: AdminDashboardWidgetKey;
  rbacModule: RbacModule;
};

export const ADMIN_DASHBOARD_WIDGET_CATALOG: AdminDashboardWidgetDefinition[] =
  [
    {
      key: AdminDashboardWidgetKey.STATS_OVERVIEW,
      rbacModule: RbacModule.DASHBOARD,
    },
    {
      key: AdminDashboardWidgetKey.QUICK_ACTIONS,
      rbacModule: RbacModule.DASHBOARD,
    },
    {
      key: AdminDashboardWidgetKey.ANNOUNCEMENTS,
      rbacModule: RbacModule.ANNOUNCEMENTS,
    },
    {
      key: AdminDashboardWidgetKey.MY_ACTIONS,
      rbacModule: RbacModule.ACTION_CENTER,
    },
    {
      key: AdminDashboardWidgetKey.PENDING_HOURS,
      rbacModule: RbacModule.REPORTS,
    },
    {
      key: AdminDashboardWidgetKey.BILLING_SNAPSHOT,
      rbacModule: RbacModule.BILLING,
    },
    {
      key: AdminDashboardWidgetKey.REPORTS_STATS,
      rbacModule: RbacModule.REPORTS,
    },
    {
      key: AdminDashboardWidgetKey.SAVED_REPORT_SUMMARIES,
      rbacModule: RbacModule.REPORTS,
    },
    {
      key: AdminDashboardWidgetKey.SUPPORT_TICKETS,
      rbacModule: RbacModule.SUPPORT_TICKETS,
    },
    {
      key: AdminDashboardWidgetKey.RECENT_VISITS,
      rbacModule: RbacModule.WORK,
    },
    {
      key: AdminDashboardWidgetKey.UPCOMING_EVENTS,
      rbacModule: RbacModule.EVENTS,
    },
    {
      key: AdminDashboardWidgetKey.AI_ASSIST_SUMMARY,
      rbacModule: RbacModule.AI_ASSIST,
    },
    {
      key: AdminDashboardWidgetKey.UNREAD_MESSAGES,
      rbacModule: RbacModule.MESSAGES,
    },
    {
      key: AdminDashboardWidgetKey.EMAIL_ALERTS,
      rbacModule: RbacModule.EMAIL_ALERTS,
    },
  ];

export const ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY = '__default__';

export const ADMIN_DASHBOARD_DEFAULT_WIDGETS: AdminDashboardWidgetKey[] = [
  AdminDashboardWidgetKey.STATS_OVERVIEW,
  AdminDashboardWidgetKey.QUICK_ACTIONS,
  AdminDashboardWidgetKey.ANNOUNCEMENTS,
  AdminDashboardWidgetKey.MY_ACTIONS,
  AdminDashboardWidgetKey.PENDING_HOURS,
];
