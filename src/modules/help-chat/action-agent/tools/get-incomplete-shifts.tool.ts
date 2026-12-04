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
  bulletList,
  deniedResult,
  describeShift,
  resolveScope,
} from './tool.helpers';

/** Phase 2 — shifts with incomplete documentation, drafts or rejections. */
@Injectable()
export class GetIncompleteShiftsTool implements ActionTool {
  readonly name = 'get_incomplete_shifts' as const;
  readonly phase = 2 as const;
  readonly orgModule = RbacModule.WORK;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const scope = resolveScope(context, args, this.orgModule);
    if (scope === 'denied') {
      return deniedResult('organization shifts');
    }

    const rows = await this.repository.findIncompleteShifts({
      orgId: context.caller.orgId,
      dspId: scope === 'self' ? context.caller.userId : null,
    });

    const subject = scope === 'self' ? 'You have' : 'Your organization has';
    if (rows.length === 0) {
      return {
        answer: `${subject} no shifts with incomplete documentation. Nice work!`,
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const lines = rows.map((row) => {
      const reason =
        row.documentation_status === 'INCOMPLETE'
          ? 'documentation incomplete'
          : row.status === 'REJECTED'
            ? 'rejected, needs changes'
            : 'not submitted yet';
      return `${describeShift(row, scope === 'org')} — ${reason}`;
    });
    return {
      answer: `${subject} ${rows.length} shift${rows.length === 1 ? '' : 's'} that need attention${rows.length >= 10 ? ' (showing the 10 most recent)' : ''}:\n${bulletList(lines)}`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
