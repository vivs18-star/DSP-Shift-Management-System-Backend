import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import { redactPhi, truncateText } from '../action-phi.util';
import { bulletList } from './tool.helpers';

/**
 * Phase 3 — published forms assigned to the caller that they still need to
 * submit (form_templates.user_roles / target_entity_ids + form_submissions).
 */
@Injectable()
export class GetPendingFormsTool implements ActionTool {
  readonly name = 'get_pending_forms' as const;
  readonly phase = 3 as const;
  readonly orgModule = RbacModule.FORMS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    _args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const rows = await this.repository.findPendingForms({
      orgId: context.caller.orgId,
      userId: context.caller.userId,
      roleId: context.access.roleId,
    });

    if (rows.length === 0) {
      return {
        answer: 'You have no pending forms to complete.',
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const lines = rows.map(
      (row) =>
        `${truncateText(redactPhi(row.name))} — ${row.submission_status === 'DRAFT' ? 'draft saved, not submitted' : 'not started'}`,
    );
    return {
      answer: `You have ${rows.length} pending form${rows.length === 1 ? '' : 's'}:\n${bulletList(lines)}\nOpen Forms in the app to complete them.`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
