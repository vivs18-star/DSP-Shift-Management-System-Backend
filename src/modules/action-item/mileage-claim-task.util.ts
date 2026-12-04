export const MILEAGE_CLAIM_TASK_KEY_PREFIX = 'MILEAGE_CLAIM';

/** Stable key so an amended claim reuses the open review task. */
export function buildMileageClaimTaskKey(visitId: string): string {
  return `${MILEAGE_CLAIM_TASK_KEY_PREFIX}:${visitId}`;
}
