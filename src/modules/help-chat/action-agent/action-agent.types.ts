import { RbacModule } from '@common/constants';

/**
 * Read-only Help Chat data lookup tools (issue #509).
 * Phase 1: get_my_shifts, get_my_clients, get_shift_details
 * Phase 2: get_shift_care_plan_status, get_incomplete_shifts, get_my_support_tickets
 * Phase 3: get_pending_forms, get_active_alerts, get_dsp_list, get_report_summary, get_client_summary
 */
export const ACTION_TOOL_NAMES = [
  'get_my_shifts',
  'get_my_clients',
  'get_shift_details',
  'get_shift_care_plan_status',
  'get_incomplete_shifts',
  'get_my_support_tickets',
  'get_pending_forms',
  'get_active_alerts',
  'get_dsp_list',
  'get_report_summary',
  'get_client_summary',
] as const;

export type ActionToolName = (typeof ACTION_TOOL_NAMES)[number];

export type ActionScope = 'self' | 'org';

export type ShiftRange = 'today' | 'tomorrow' | 'week' | 'upcoming' | 'recent';

export type ActionToolArgs = {
  shiftId?: string;
  clientId?: string;
  range?: ShiftRange;
  scope?: ActionScope;
};

export type ActionToolInvocation = {
  tool: ActionToolName;
  args: ActionToolArgs;
};

/** Authenticated caller, always taken from the verified JWT (never from the message). */
export type ActionCallerContext = {
  orgId: string;
  userId: string;
  sessionId?: string;
};

/** Caller access resolved from the role/permission matrix in Postgres. */
export type ActionAccess = {
  roleId: string;
  roleSlug: string;
  isSuperAdmin: boolean;
  isDsp: boolean;
  isFamilyPortal: boolean;
  viewableModules: ReadonlySet<string>;
};

export type ActionToolContext = {
  caller: ActionCallerContext;
  access: ActionAccess;
  now: Date;
};

export type ActionToolOutcome = 'ok' | 'not_found' | 'denied' | 'invalid';

export type ActionToolResult = {
  answer: string;
  rowCount: number;
  outcome: ActionToolOutcome;
};

export interface ActionTool {
  readonly name: ActionToolName;
  readonly phase: 1 | 2 | 3;
  /** RBAC module that gates org-wide (non-self) reads for this tool. */
  readonly orgModule: RbacModule;
  execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult>;
}

export type ActionAgentReply = {
  agent: string;
  answer: string;
  toolsUsed: string[];
  grounded: boolean;
  fallbackReason: string | null;
};
