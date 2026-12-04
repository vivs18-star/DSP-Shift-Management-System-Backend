import { DashboardService } from '@modules/dashboard/dashboard.service';
import { AiAssistService } from '@modules/ai-assist/ai-assist.service';
import { VisitService } from '@modules/visit/visit.service';
import {
  buildAnalyticsWindows,
  formatWindowRange,
  resolveAnalyticsWindow,
  windowDateLabel,
} from '../../utils/analytics-windows.util';
import type { ToolDefinition } from '../types';
import {
  ADMIN_ANALYTICS_ROUTES,
  resolveNavigateAdmin,
} from '../navigation.routes';

function unwrapData<T>(response: { data?: T } | T): T {
  if (response && typeof response === 'object' && 'data' in response) {
    return (response as { data: T }).data;
  }
  return response as T;
}

export function createDashboardToolDefinitions(deps: {
  dashboardService: DashboardService;
  aiAssistService: AiAssistService;
  visitService: VisitService;
}): ToolDefinition[] {
  const { dashboardService, aiAssistService, visitService } = deps;

  return [
    {
      name: 'get_dashboard_counts',
      domain: 'dashboard',
      description:
        'Admin dashboard KPIs: active DSPs/clients on shift, totals, care coordinators',
      handler: async (orgId) => {
        const result = await dashboardService.getStats(orgId);
        return { tool: 'get_dashboard_counts', counts: unwrapData(result) };
      },
    },
    {
      name: 'get_visit_statistics',
      domain: 'visits',
      description:
        'Visit/shift statistics for a date range: total shifts, hours, unique DSPs and clients',
      handler: async (orgId, args) => {
        let startDate = args.start_date as string | undefined;
        let endDate = args.end_date as string | undefined;
        let windowKey: ReturnType<typeof resolveAnalyticsWindow> | null = null;

        if (args.time_window && !startDate && !endDate) {
          windowKey = resolveAnalyticsWindow(String(args.time_window));
          const window = buildAnalyticsWindows()[windowKey];
          startDate = window.start.toISOString().slice(0, 10);
          endDate = window.end.toISOString().slice(0, 10);
        }

        const result = await visitService.getVisitStatistics(orgId, {
          optionsOnly: '',
          startDate,
          endDate,
        });
        const rangeStart = startDate ? new Date(startDate) : null;
        const rangeEnd = endDate ? new Date(endDate) : null;

        return {
          tool: 'get_visit_statistics',
          statistics: unwrapData(result),
          window: windowKey,
          window_label: windowKey ? windowDateLabel(windowKey) : null,
          date_label:
            rangeStart && rangeEnd
              ? formatWindowRange(rangeStart, rangeEnd)
              : null,
          start_date: startDate ?? null,
          end_date: endDate ?? null,
        };
      },
    },
    {
      name: 'get_ai_assist_summary',
      domain: 'ai_operations',
      description:
        'AI Assist review queue stats: generated today, accepted/edited/rejected, queue size, incidents',
      handler: async (orgId) => {
        const result = await aiAssistService.getStats(orgId);
        return {
          tool: 'get_ai_assist_summary',
          ai_assist: unwrapData(result),
        };
      },
    },
    {
      name: 'get_pending_hours_summary',
      domain: 'reports',
      description:
        'Pending hours report summary for a date range (unbilled/unapproved shift hours)',
      handler: async (orgId, args) => {
        const end = (args.end_date as string | undefined) ?? new Date().toISOString().slice(0, 10);
        const start =
          (args.start_date as string | undefined) ??
          new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const result = await visitService.getPendingHoursReport(orgId, start, end);
        const data = unwrapData(result) as Record<string, unknown>;
        return {
          tool: 'get_pending_hours_summary',
          start_date: start,
          end_date: end,
          summary: {
            totalPendingHours: data.totalPendingHours,
            totalPendingShifts:
              data.totalQueueEvents ?? data.totalPendingShifts ?? 0,
            dspsAffected: data.dspsAffected ?? 0,
            rowCount: Array.isArray(data.dspBreakdown)
              ? data.dspBreakdown.length
              : 0,
          },
          rows: Array.isArray(data.dspBreakdown)
            ? data.dspBreakdown.slice(0, 20)
            : [],
        };
      },
    },
    {
      name: 'navigate_admin',
      domain: 'navigation',
      description:
        'Open an admin portal page in a new tab. Args: route_key (required), reason (optional)',
      handler: async (_orgId, args) => {
        const routeKey = String(args.route_key || '');
        const reason = args.reason ? String(args.reason) : undefined;
        return resolveNavigateAdmin(routeKey, reason);
      },
    },
    {
      name: 'list_admin_routes',
      domain: 'navigation',
      description: 'List allowlisted admin navigation route keys',
      handler: async () => ({
        tool: 'list_admin_routes',
        routes: Object.entries(ADMIN_ANALYTICS_ROUTES).map(([key, value]) => ({
          route_key: key,
          path: value.path,
          label: value.label,
        })),
      }),
    },
  ];
}
