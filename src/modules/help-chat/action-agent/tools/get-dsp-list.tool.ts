import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import { humanizeStatus, staffName } from '../action-phi.util';
import { bulletList, canViewModule, deniedResult } from './tool.helpers';

/** Phase 3 (admin) — DSPs in the caller's org. Requires DSP_MANAGEMENT view permission. */
@Injectable()
export class GetDspListTool implements ActionTool {
  readonly name = 'get_dsp_list' as const;
  readonly phase = 3 as const;
  readonly orgModule = RbacModule.DSP_MANAGEMENT;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    _args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    if (!canViewModule(context, this.orgModule)) {
      return deniedResult('the DSP list');
    }

    const rows = await this.repository.findDsps(context.caller.orgId);
    if (rows.length === 0) {
      return {
        answer: 'Your organization has no DSPs yet.',
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const lines = rows.map(
      (row) =>
        `${staffName(row.first_name, row.last_name)} · ${humanizeStatus(row.status)} · ${Number(row.client_count)} assigned client${Number(row.client_count) === 1 ? '' : 's'}`,
    );
    return {
      answer: `Your organization has ${rows.length} DSP${rows.length === 1 ? '' : 's'}${rows.length >= 10 ? ' (showing the first 10)' : ''}:\n${bulletList(lines)}`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
