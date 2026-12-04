export const CLOCKOUT_TIME_CHANGE_TASK_KEY_PREFIX = 'CLOCKOUT_TIME_CHANGE';

export function buildClockoutTimeChangeTaskKey(
  adjustmentRequestId: string,
): string {
  return `${CLOCKOUT_TIME_CHANGE_TASK_KEY_PREFIX}:${adjustmentRequestId}`;
}
