import { RbacModule } from '@common/constants';
import {
  ActionScope,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
  ShiftRange,
} from '../action-agent.types';
import { ShiftRow } from '../action.repository';
import {
  clientInitials,
  formatDateTime,
  humanizeStatus,
  staffName,
} from '../action-phi.util';

const DAY_MS = 24 * 60 * 60 * 1000;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | undefined | null): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function canViewModule(
  context: ActionToolContext,
  module: RbacModule,
): boolean {
  if (context.access.isSuperAdmin) {
    return true;
  }
  if (context.access.isDsp || context.access.isFamilyPortal) {
    return false;
  }
  return context.access.viewableModules.has(module);
}

/**
 * DSPs are always limited to their own data. Other staff get org-wide reads
 * when their role can view the gating RBAC module; an explicit "my …" request
 * stays self-scoped. An explicit org-wide request without permission is denied.
 */
export function resolveScope(
  context: ActionToolContext,
  args: ActionToolArgs,
  module: RbacModule,
): ActionScope | 'denied' {
  if (context.access.isDsp) {
    return 'self';
  }
  if (args.scope === 'self') {
    return 'self';
  }
  if (canViewModule(context, module)) {
    return 'org';
  }
  return args.scope === 'org' ? 'denied' : 'self';
}

export function deniedResult(what: string): ActionToolResult {
  return {
    answer: `You don't have permission to view ${what}. Ask your administrator if you need access.`,
    rowCount: 0,
    outcome: 'denied',
  };
}

export function notFoundResult(what: string): ActionToolResult {
  return {
    answer: `I couldn't find ${what} that you have access to.`,
    rowCount: 0,
    outcome: 'not_found',
  };
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

export type ShiftWindow = {
  from: Date | null;
  to: Date | null;
  order: 'ASC' | 'DESC';
  label: string;
};

/** Time windows are computed in UTC (v1). */
export function shiftWindow(range: ShiftRange | undefined, now: Date): ShiftWindow {
  const today = startOfUtcDay(now);
  switch (range) {
    case 'today':
      return {
        from: today,
        to: new Date(today.getTime() + DAY_MS),
        order: 'ASC',
        label: 'today',
      };
    case 'tomorrow':
      return {
        from: new Date(today.getTime() + DAY_MS),
        to: new Date(today.getTime() + 2 * DAY_MS),
        order: 'ASC',
        label: 'tomorrow',
      };
    case 'week':
      return {
        from: today,
        to: new Date(today.getTime() + 7 * DAY_MS),
        order: 'ASC',
        label: 'in the next 7 days',
      };
    case 'recent':
      return {
        from: new Date(today.getTime() - 7 * DAY_MS),
        to: now,
        order: 'DESC',
        label: 'in the last 7 days',
      };
    case 'upcoming':
    default:
      return {
        from: today,
        to: null,
        order: 'ASC',
        label: 'from today onward',
      };
  }
}

/** One-line, PHI-minimised shift description (client initials, no notes). */
export function describeShift(row: ShiftRow, includeDsp: boolean): string {
  const start = row.scheduled_start_at ?? row.started_at;
  const end = row.scheduled_end_at ?? row.ended_at;
  const parts = [
    `${formatDateTime(start)} – ${end ? formatDateTime(end) : 'open'}`,
    `client ${clientInitials(row.client_first_name, row.client_last_name)}`,
  ];
  if (includeDsp) {
    parts.push(`DSP ${staffName(row.dsp_first_name, row.dsp_last_name)}`);
  }
  parts.push(`status ${humanizeStatus(row.status)}`);
  return `${parts.join(' · ')} (shift ID ${row.id})`;
}

export function bulletList(lines: string[]): string {
  return lines.map((line) => `- ${line}`).join('\n');
}
