import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository } from '../action.repository';
import { formatDate, humanizeStatus } from '../action-phi.util';
import { bulletList, deniedResult, resolveScope } from './tool.helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Phase 3 — shift totals by status, hours worked and incomplete documentation
 * for the last 7 days (or the last 24 hours when "today" is asked). Org-wide totals need
 * REPORTS view permission; DSPs get their own totals.
 */
@Injectable()
export class GetReportSummaryTool implements ActionTool {
  readonly name = 'get_report_summary' as const;
  readonly phase = 3 as const;
  readonly orgModule = RbacModule.REPORTS;

  constructor(private readonly repository: ActionRepository) {}

  async execute(
    context: ActionToolContext,
    args: ActionToolArgs,
  ): Promise<ActionToolResult> {
    const scope = resolveScope(context, args, this.orgModule);
    if (scope === 'denied') {
      return deniedResult('organization reports');
    }

    const days = args.range === 'today' ? 1 : 7;
    const to = context.now;
    const from = new Date(to.getTime() - days * DAY_MS);
    const rows = await this.repository.summarizeShifts({
      orgId: context.caller.orgId,
      dspId: scope === 'self' ? context.caller.userId : null,
      from,
      to,
    });

    const period = `${formatDate(from)} to ${formatDate(to)}`;
    const subject = scope === 'self' ? 'Your' : 'Organization';
    const total = rows.reduce((sum, row) => sum + Number(row.total), 0);
    if (total === 0) {
      return {
        answer: `${subject} report summary (${period}): no shifts in this period.`,
        rowCount: 0,
        outcome: 'ok',
      };
    }

    const hours = rows.reduce((sum, row) => sum + Number(row.hours), 0);
    const incomplete = rows.reduce(
      (sum, row) => sum + Number(row.incomplete_docs),
      0,
    );
    const byStatus = [...rows]
      .sort((a, b) => Number(b.total) - Number(a.total))
      .map((row) => `${humanizeStatus(row.status)}: ${Number(row.total)}`);

    const lines = [
      `${subject} report summary (${period}):`,
      `- Shifts: ${total}`,
      `- Hours worked: ${hours.toFixed(1)}`,
      `- Shifts with incomplete documentation: ${incomplete}`,
      'By status:',
      bulletList(byStatus).replace(/^- /gm, '  - '),
    ];
    return { answer: lines.join('\n'), rowCount: total, outcome: 'ok' };
  }
}
