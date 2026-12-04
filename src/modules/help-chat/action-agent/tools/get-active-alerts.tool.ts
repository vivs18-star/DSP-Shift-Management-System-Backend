import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import {
  formatDateTime,
  humanizeStatus,
  redactPhi,
  truncateText,
} from '../action-phi.util';
import { bulletList, deniedResult, resolveScope } from './tool.helpers';

/** Phase 3 — open Action Center alerts (action_items of type ALERT). Details are never returned. */
@Injectable()
export class GetActiveAlertsTool implements ActionTool {
  readonly name = 'get_active_alerts' as const;
  readonly phase = 3 as const;
  readonly orgModule = RbacModule.ALERTS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const scope = resolveScope(context, args, this.orgModule);
    if (scope === 'denied') {
      return deniedResult('organization alerts');
    }

    const rows = await this.repository.findActiveAlerts({
      orgId: context.caller.orgId,
      userId: scope === 'self' ? context.caller.userId : null,
    });

    const subject = scope === 'self' ? 'You have' : 'Your organization has';
    if (rows.length === 0) {
      return {
        answer: `${subject} no active alerts.`,
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const lines = rows.map(
      (row) =>
        `${humanizeStatus(row.priority)} · ${truncateText(redactPhi(row.title))} · ${humanizeStatus(row.status)} (raised ${formatDateTime(row.created_at)})`,
    );
    return {
      answer: `${subject} ${rows.length} active alert${rows.length === 1 ? '' : 's'}${rows.length >= 10 ? ' (showing the top 10)' : ''}:\n${bulletList(lines)}`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
