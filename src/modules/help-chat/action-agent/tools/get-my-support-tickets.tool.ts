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
import { bulletList } from './tool.helpers';

/** Phase 2 — support tickets the caller requested or created (always self-scoped). */
@Injectable()
export class GetMySupportTicketsTool implements ActionTool {
  readonly name = 'get_my_support_tickets' as const;
  readonly phase = 2 as const;
  readonly orgModule = RbacModule.SUPPORT_TICKETS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    _args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const rows = await this.repository.findSupportTickets({
      orgId: context.caller.orgId,
      userId: context.caller.userId,
      openOnly: false,
    });

    if (rows.length === 0) {
      return {
        answer: "You don't have any support tickets.",
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const lines = rows.map(
      (row) =>
        `${row.ticket_number} · ${humanizeStatus(row.status)} · ${humanizeStatus(row.priority)} priority · "${truncateText(redactPhi(row.subject))}" (updated ${formatDateTime(row.updated_at)})`,
    );
    return {
      answer: `Your ${rows.length} most recent support ticket${rows.length === 1 ? '' : 's'}:\n${bulletList(lines)}`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
