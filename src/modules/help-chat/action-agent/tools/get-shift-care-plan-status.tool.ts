import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import { clientInitials, formatDateTime } from '../action-phi.util';
import { notFoundResult } from './tool.helpers';
import { loadAccessibleShift } from './get-shift-details.tool';

/** Phase 2 — care plan checklist progress for one shift (counts only, no comments). */
@Injectable()
export class GetShiftCarePlanStatusTool implements ActionTool {
  readonly name = 'get_shift_care_plan_status' as const;
  readonly phase = 2 as const;
  readonly orgModule = RbacModule.WORK;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const shift = await loadAccessibleShift(
      this.repository,
      context,
      args.shiftId,
    );
    if (!shift) {
      return notFoundResult(args.shiftId ? 'that shift' : 'a current shift');
    }

    const rows = await this.repository.summarizeCarePlanItems(shift.id);
    const label = `shift ${shift.id} (client ${clientInitials(shift.client_first_name, shift.client_last_name)}, ${formatDateTime(shift.scheduled_start_at ?? shift.started_at)})`;

    const count = (status: string) =>
      rows
        .filter((row) => row.status === status)
        .reduce((sum, row) => sum + Number(row.total), 0);
    const total = rows.reduce((sum, row) => sum + Number(row.total), 0);

    if (total === 0) {
      return {
        answer: `There are no care plan checklist items on ${label}.`,
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const completed = count('COMPLETED');
    const skipped = count('SKIPPED');
    const pending = count('PENDING');
    const requiredPending = rows
      .filter((row) => row.status === 'PENDING')
      .reduce((sum, row) => sum + Number(row.required_total), 0);

    const lines = [
      `Care plan status for ${label}:`,
      `- Completed: ${completed} of ${total}`,
      `- Skipped: ${skipped}`,
      `- Still pending: ${pending}${requiredPending > 0 ? ` (${requiredPending} required)` : ''}`,
    ];
    return { answer: lines.join('\n'), rowCount: total, outcome: 'ok' };
  }
}
