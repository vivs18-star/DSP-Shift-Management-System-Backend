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
import { bulletList, deniedResult, resolveScope } from './tool.helpers';

/** Phase 1 — clients assigned to the caller (all org clients for permitted staff). */
@Injectable()
export class GetMyClientsTool implements ActionTool {
  readonly name = 'get_my_clients' as const;
  readonly phase = 1 as const;
  readonly orgModule = RbacModule.CLIENTS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const scope = resolveScope(context, args, this.orgModule);
    if (scope === 'denied') {
      return deniedResult('organization clients');
    }

    const rows = await this.repository.findClients({
      orgId: context.caller.orgId,
      dspId: scope === 'self' ? context.caller.userId : null,
    });

    if (rows.length === 0) {
      return {
        answer:
          scope === 'self'
            ? 'You have no clients assigned to you right now.'
            : 'Your organization has no clients yet.',
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const header =
      scope === 'self'
        ? `You are assigned to ${rows.length} client${rows.length === 1 ? '' : 's'}`
        : `Your organization has ${rows.length} client${rows.length === 1 ? '' : 's'}`;
    const suffix = rows.length >= 10 ? ' (showing the first 10)' : '';
    const lines = rows.map(
      (row) =>
        `${clientInitials(row.first_name, row.last_name)} · status ${humanizeStatus(row.status)} (client ID ${row.id})`,
    );
    return {
      answer: `${header}${suffix}:\n${bulletList(lines)}\nClients are shown by initials only; open the client profile in the app for details.`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
