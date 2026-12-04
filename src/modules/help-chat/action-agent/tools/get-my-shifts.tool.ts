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
  shiftWindow,
} from './tool.helpers';

/** Phase 1 — the caller's shifts (org shifts for permitted staff). */
@Injectable()
export class GetMyShiftsTool implements ActionTool {
  readonly name = 'get_my_shifts' as const;
  readonly phase = 1 as const;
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

    const window = shiftWindow(args.range, context.now);
    const rows = await this.repository.findShifts({
      orgId: context.caller.orgId,
      dspId: scope === 'self' ? context.caller.userId : null,
      from: window.from,
      to: window.to,
      order: window.order,
    });

    const subject = scope === 'self' ? 'You have' : 'Your organization has';
    if (rows.length === 0) {
      return {
        answer: `${subject} no shifts ${window.label}.`,
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const header = `${subject} ${rows.length} shift${rows.length === 1 ? '' : 's'} ${window.label}${rows.length >= 10 ? ' (showing the first 10)' : ''}:`;
    return {
      answer: `${header}\n${bulletList(rows.map((row) => describeShift(row, scope === 'org')))}`,
      rowCount: rows.length,
      outcome: 'ok',
    };
  }
}
