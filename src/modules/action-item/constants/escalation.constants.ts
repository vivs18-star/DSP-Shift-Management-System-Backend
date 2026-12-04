export const INCOMPLETE_SHIFT_ESCALATION_TYPE = 'INCOMPLETE_SHIFT_ESCALATION';

export const WORKFLOW_TASK_ACTION = {
  APPROVE_REJECT_SHIFT: 'APPROVE_REJECT_SHIFT',
} as const;

export type WorkflowTaskAction =
  (typeof WORKFLOW_TASK_ACTION)[keyof typeof WORKFLOW_TASK_ACTION];

export function buildIncompleteShiftEscalationDedupKey(
  visitId: string,
): string {
  return `${visitId}:${INCOMPLETE_SHIFT_ESCALATION_TYPE}`;
}
