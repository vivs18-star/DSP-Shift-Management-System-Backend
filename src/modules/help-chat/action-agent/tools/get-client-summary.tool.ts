import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import { clientInitials, humanizeStatus } from '../action-phi.util';
import {
  bulletList,
  canViewModule,
  deniedResult,
  isUuid,
  notFoundResult,
  resolveScope,
} from './tool.helpers';

function formatNumber(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return 'not set';
  }
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : 'not set';
}

/**
 * Phase 3 — with a client ID: one client's activity summary (initials, hours
 * balance, shift counts, open alerts; no contact details, notes or care plan
 * text). Without one: client counts by status. DSPs only see assigned clients.
 */
@Injectable()
export class GetClientSummaryTool implements ActionTool {
  readonly name = 'get_client_summary' as const;
  readonly phase = 3 as const;
  readonly orgModule = RbacModule.CLIENTS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    if (args.clientId) {
      return this.summarizeOne(context, args.clientId);
    }

    const scope = resolveScope(context, args, this.orgModule);
    if (scope === 'denied') {
      return deniedResult('organization clients');
    }
    const rows = await this.repository.countClientsByStatus(
      context.caller.orgId,
      scope === 'self' ? context.caller.userId : null,
    );
    const total = rows.reduce((sum, row) => sum + Number(row.total), 0);
    const subject =
      scope === 'self' ? 'Your assigned clients' : 'Organization clients';
    if (total === 0) {
      return {
        answer: `${subject}: none.`,
        rowCount: 0,
        outcome: 'ok',
      };
    }
    const lines = rows.map(
      (row) => `${humanizeStatus(row.status)}: ${Number(row.total)}`,
    );
    return {
      answer: `${subject}: ${total} total\n${bulletList(lines)}\nAsk about a specific client ID for a detailed summary.`,
      rowCount: total,
      outcome: 'ok',
    };
  }

  private async summarizeOne(
    context: ActionToolContext,
    clientId: string,
  ): Promise<ActionToolResult> {
    if (!isUuid(clientId)) {
      return notFoundResult('that client');
    }
    const { orgId, userId } = context.caller;
    const allowed =
      canViewModule(context, this.orgModule) ||
      (await this.repository.isClientAssignedToDsp(orgId, clientId, userId));
    if (!allowed) {
      return notFoundResult('that client');
    }

    const client = await this.repository.findClientDetail(
      orgId,
      clientId,
      context.now,
    );
    if (!client) {
      return notFoundResult('that client');
    }

    const lines = [
      `Client ${clientInitials(client.first_name, client.last_name)} (client ID ${client.id})`,
      `- Status: ${humanizeStatus(client.status)}`,
      `- Available hours: ${formatNumber(client.available_hours)} of ${formatNumber(client.monthly_hours_allocation)} monthly`,
      `- Available miles: ${formatNumber(client.available_miles)}`,
      `- Shifts in the last 30 days: ${Number(client.shifts_last_30_days)}`,
      `- Upcoming shifts: ${Number(client.upcoming_shifts)}`,
      `- Open alerts: ${Number(client.open_alerts)}`,
    ];
    return { answer: lines.join('\n'), rowCount: 1, outcome: 'ok' };
  }
}
