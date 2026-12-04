import {
  buildIncompleteShiftEscalationDedupKey,
  INCOMPLETE_SHIFT_ESCALATION_TYPE,
  WORKFLOW_TASK_ACTION,
} from './escalation.constants';

describe('escalation.constants', () => {
  it('builds a deterministic dedup key per visit', () => {
    const visitId = 'visit-123';
    expect(buildIncompleteShiftEscalationDedupKey(visitId)).toBe(
      `${visitId}:${INCOMPLETE_SHIFT_ESCALATION_TYPE}`,
    );
  });

  it('exports approve/reject shift action type', () => {
    expect(WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT).toBe(
      'APPROVE_REJECT_SHIFT',
    );
  });
});
