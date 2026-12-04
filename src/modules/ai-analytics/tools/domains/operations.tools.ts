import { AiAnalyticsSqlProvider } from '../../ai-analytics-sql.provider';
import type { ToolDefinition } from '../types';

export function createOperationsToolDefinitions(
  sqlProvider: AiAnalyticsSqlProvider,
): ToolDefinition[] {
  return [
    {
      name: 'get_visit_status_counts',
      domain: 'visits',
      description:
        'Shift/visit counts grouped by status for today, this_week, or this_month',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getVisitStatusCounts(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_visit_status_counts', ...data };
      },
    },
    {
      name: 'get_running_shifts_summary',
      domain: 'visits',
      description: 'Currently running shifts and pending clock-in queue size',
      handler: async (orgId) => {
        const summary = await sqlProvider.getRunningShiftsSummary(orgId);
        return { tool: 'get_running_shifts_summary', ...summary };
      },
    },
    {
      name: 'get_scheduled_shifts_summary',
      domain: 'visits',
      description:
        'Shifts scheduled on a specific calendar day (use relative: today|tomorrow|yesterday or date YYYY-MM-DD)',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getScheduledShiftsSummary(orgId, args);
        return { tool: 'get_scheduled_shifts_summary', ...data };
      },
    },
    {
      name: 'get_documentation_backlog',
      domain: 'compliance',
      description:
        'Incomplete shift documentation and visits awaiting review',
      handler: async (orgId) => {
        const backlog = await sqlProvider.getDocumentationBacklog(orgId);
        return { tool: 'get_documentation_backlog', ...backlog };
      },
    },
    {
      name: 'get_action_center_summary',
      domain: 'action_center',
      description: 'Open action items, alerts, and tasks in the Action Center',
      handler: async (orgId) => {
        const summary = await sqlProvider.getActionCenterSummary(orgId);
        return { tool: 'get_action_center_summary', ...summary };
      },
    },
    {
      name: 'get_support_ticket_summary',
      domain: 'support',
      description:
        'Open support tickets with status, category, priority, and source (help chat vs manual)',
      handler: async (orgId) => {
        const summary = await sqlProvider.getSupportTicketSummary(orgId);
        return { tool: 'get_support_ticket_summary', ...summary };
      },
    },
    {
      name: 'get_workforce_joins',
      domain: 'workforce',
      description:
        'New DSPs and clients joined in today, this_week, last_week, this_month, or last_month',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getWorkforceJoins(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_workforce_joins', ...data };
      },
    },
    {
      name: 'get_alert_type_breakdown',
      domain: 'action_center',
      description: 'Open Action Center alerts grouped by alert type',
      handler: async (orgId) => {
        const data = await sqlProvider.getAlertTypeBreakdown(orgId);
        return { tool: 'get_alert_type_breakdown', ...data };
      },
    },
    {
      name: 'get_billing_pipeline_counts',
      domain: 'reports',
      description:
        'Shifts stuck before billing vs approved/rejected for a time window',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getBillingPipelineCounts(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_billing_pipeline_counts', ...data };
      },
    },
    {
      name: 'get_mileage_review_backlog',
      domain: 'reports',
      description: 'Mileage claims waiting for admin review',
      handler: async (orgId) => {
        const data = await sqlProvider.getMileageReviewBacklog(orgId);
        return { tool: 'get_mileage_review_backlog', ...data };
      },
    },
    {
      name: 'get_certification_expiry_summary',
      domain: 'compliance',
      description:
        'DSP certifications and licenses that are expired or expiring soon',
      handler: async (orgId) => {
        const data = await sqlProvider.getCertificationExpirySummary(orgId);
        return { tool: 'get_certification_expiry_summary', ...data };
      },
    },
    {
      name: 'get_dsp_availability_coverage',
      domain: 'workforce',
      description: 'Active DSPs with vs without availability configured',
      handler: async (orgId) => {
        const data = await sqlProvider.getDspAvailabilityCoverage(orgId);
        return { tool: 'get_dsp_availability_coverage', ...data };
      },
    },
    {
      name: 'get_shift_exceptions_summary',
      domain: 'visits',
      description:
        'Cancelled, rejected, and in-review shifts for a time window',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getShiftExceptionsSummary(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_shift_exceptions_summary', ...data };
      },
    },
    {
      name: 'get_ai_validation_failures',
      domain: 'ai_operations',
      description:
        'Shifts that failed AI documentation checks or were incident-flagged',
      handler: async (orgId) => {
        const data = await sqlProvider.getAiValidationFailures(orgId);
        return { tool: 'get_ai_validation_failures', ...data };
      },
    },
    {
      name: 'get_unfinished_shifts_summary',
      domain: 'visits',
      description:
        'Overdue scheduled/pending clock-in shifts plus cancelled, rejected, and completed-but-incomplete docs. There is no MISSED status.',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getUnfinishedShiftsSummary(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_unfinished_shifts_summary', ...data };
      },
    },
    {
      name: 'get_incomplete_shift_rankings',
      domain: 'visits',
      description:
        'DSPs and clients ranked by incomplete documentation count',
      handler: async (orgId) => {
        const data = await sqlProvider.getIncompleteShiftRankings(orgId);
        return { tool: 'get_incomplete_shift_rankings', ...data };
      },
    },
    {
      name: 'get_client_attention_summary',
      domain: 'clients',
      description:
        'Clients needing attention from incomplete docs, open alerts, and linked tickets',
      handler: async (orgId) => {
        const data = await sqlProvider.getClientAttentionSummary(orgId);
        return { tool: 'get_client_attention_summary', ...data };
      },
    },
    {
      name: 'get_client_linked_issues',
      domain: 'support',
      description:
        'Open support tickets linked to a client record (not a family complaint feed)',
      handler: async (orgId) => {
        const data = await sqlProvider.getClientLinkedIssues(orgId);
        return { tool: 'get_client_linked_issues', ...data };
      },
    },
    {
      name: 'get_recurring_problems',
      domain: 'operations',
      description:
        'Repeat incomplete-doc DSPs and repeat same-type client alerts in a window',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getRecurringProblems(
          orgId,
          args.time_window as string | undefined,
        );
        return { tool: 'get_recurring_problems', ...data };
      },
    },
    {
      name: 'get_documentation_delay_breakdown',
      domain: 'compliance',
      description:
        'Incomplete documentation aging under 24h / 24-48h / over 48h, plus top DSPs',
      handler: async (orgId) => {
        const data = await sqlProvider.getDocumentationDelayBreakdown(orgId);
        return { tool: 'get_documentation_delay_breakdown', ...data };
      },
    },
    {
      name: 'get_scheduling_gaps',
      domain: 'visits',
      description:
        'Scheduled shift counts for the next 7 days and days with zero coverage',
      handler: async (orgId) => {
        const data = await sqlProvider.getSchedulingGaps(orgId);
        return { tool: 'get_scheduling_gaps', ...data };
      },
    },
    {
      name: 'get_week_over_week_ops',
      domain: 'reports',
      description:
        'This week vs last week for created shifts, cancelled, rejected, incomplete docs, and open alerts',
      handler: async (orgId) => {
        const data = await sqlProvider.getWeekOverWeekOps(orgId);
        return { tool: 'get_week_over_week_ops', ...data };
      },
    },
  ];
}
