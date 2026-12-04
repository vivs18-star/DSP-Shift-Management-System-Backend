import { Injectable } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ActionTool,
  ActionToolArgs,
  ActionToolContext,
  ActionToolResult,
} from '../action-agent.types';
import { ActionRepository, ShiftRow } from '../action.repository';
import {
  clientInitials,
  formatDateTime,
  humanizeStatus,
  staffName,
} from '../action-phi.util';
import { canViewModule, isUuid, notFoundResult } from './tool.helpers';

/**
 * Load a shift the caller may see: it must belong to the caller's org and,
 * unless the caller can view org work, be the caller's own shift. A shift the
 * caller may not see is reported exactly like a missing one (no existence leak).
 * Without a shift ID the DSP's current/most recent shift is used.
 */
export async function loadAccessibleShift(
  repository: ActionRepository,
  context: ActionToolContext,
  shiftId: string | undefined,
): Promise<ShiftRow | null> {
  const { orgId, userId } = context.caller;
  if (!shiftId) {
    return repository.findCurrentShiftForDsp(orgId, userId, context.now);
  }
  if (!isUuid(shiftId)) {
    return null;
  }
  const shift = await repository.fetchShiftById(orgId, shiftId);
  if (!shift) {
    return null;
  }
  if (shift.caregiver_id === userId) {
    return shift;
  }
  return canViewModule(context, RbacModule.WORK) ? shift : null;
}

/** Phase 1 — details for one shift, with ownership enforced. Notes are never returned (v1). */
@Injectable()
export class GetShiftDetailsTool implements ActionTool {
  readonly name = 'get_shift_details' as const;
  readonly phase = 1 as const;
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

    const lines = [
      `Shift ${shift.id}`,
      `- Status: ${humanizeStatus(shift.status)}`,
      `- Scheduled: ${formatDateTime(shift.scheduled_start_at)} – ${formatDateTime(shift.scheduled_end_at)}`,
      `- Clocked in: ${formatDateTime(shift.started_at)}`,
      `- Clocked out: ${formatDateTime(shift.ended_at)}`,
      `- Client: ${clientInitials(shift.client_first_name, shift.client_last_name)}`,
      `- DSP: ${shift.caregiver_id === context.caller.userId ? 'you' : staffName(shift.dsp_first_name, shift.dsp_last_name)}`,
      `- Service type: ${shift.service_type?.trim() || 'not set'}`,
      `- Documentation: ${humanizeStatus(shift.documentation_status)}`,
      'Shift notes are not shown in Help Chat; open the shift in the app to read them.',
    ];
    return { answer: lines.join('\n'), rowCount: 1, outcome: 'ok' };
  }
}
