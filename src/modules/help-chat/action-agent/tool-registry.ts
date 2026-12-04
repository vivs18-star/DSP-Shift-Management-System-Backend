import { Injectable } from '@nestjs/common';
import { ActionTool, ActionToolName } from './action-agent.types';
import { GetMyShiftsTool } from './tools/get-my-shifts.tool';
import { GetMyClientsTool } from './tools/get-my-clients.tool';
import { GetShiftDetailsTool } from './tools/get-shift-details.tool';
import { GetShiftCarePlanStatusTool } from './tools/get-shift-care-plan-status.tool';
import { GetIncompleteShiftsTool } from './tools/get-incomplete-shifts.tool';
import { GetMySupportTicketsTool } from './tools/get-my-support-tickets.tool';
import { GetPendingFormsTool } from './tools/get-pending-forms.tool';
import { GetActiveAlertsTool } from './tools/get-active-alerts.tool';
import { GetDspListTool } from './tools/get-dsp-list.tool';
import { GetReportSummaryTool } from './tools/get-report-summary.tool';
import { GetClientSummaryTool } from './tools/get-client-summary.tool';

export const ACTION_TOOL_PROVIDERS = [
  GetMyShiftsTool,
  GetMyClientsTool,
  GetShiftDetailsTool,
  GetShiftCarePlanStatusTool,
  GetIncompleteShiftsTool,
  GetMySupportTicketsTool,
  GetPendingFormsTool,
  GetActiveAlertsTool,
  GetDspListTool,
  GetReportSummaryTool,
  GetClientSummaryTool,
];

/** Name → tool lookup for the Action Agent. All registered tools are read-only. */
@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<ActionToolName, ActionTool>();

  constructor(
    getMyShifts: GetMyShiftsTool,
    getMyClients: GetMyClientsTool,
    getShiftDetails: GetShiftDetailsTool,
    getShiftCarePlanStatus: GetShiftCarePlanStatusTool,
    getIncompleteShifts: GetIncompleteShiftsTool,
    getMySupportTickets: GetMySupportTicketsTool,
    getPendingForms: GetPendingFormsTool,
    getActiveAlerts: GetActiveAlertsTool,
    getDspList: GetDspListTool,
    getReportSummary: GetReportSummaryTool,
    getClientSummary: GetClientSummaryTool,
  ) {
    [
      getMyShifts,
      getMyClients,
      getShiftDetails,
      getShiftCarePlanStatus,
      getIncompleteShifts,
      getMySupportTickets,
      getPendingForms,
      getActiveAlerts,
      getDspList,
      getReportSummary,
      getClientSummary,
    ].forEach((tool) => this.register(tool));
  }

  register(tool: ActionTool): void {
    this.tools.set(tool.name, tool);
  }

  get(name: ActionToolName): ActionTool | undefined {
    return this.tools.get(name);
  }

  list(): ActionTool[] {
    return [...this.tools.values()];
  }
}
