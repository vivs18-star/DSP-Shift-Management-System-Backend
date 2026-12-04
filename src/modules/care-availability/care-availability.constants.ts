export const CARE_WEEKDAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

export type CareWeekday = (typeof CARE_WEEKDAYS)[number];

export const CARE_AVAILABILITY_CATEGORIES = [
  'CARE_EMPLOYMENT_TYPE',
  'CARE_MILES',
  'CARE_EMERGENCY_DISTANCE',
  'CARE_TIME_RANGE',
  'CARE_NOT_WILLING',
  'CARE_NURSE_SKILL',
  'CARE_OIS_LEVEL',
  'CARE_LANGUAGE',
  'CARE_SPECIALIZATION',
] as const;

export type CareAvailabilityCategory =
  (typeof CARE_AVAILABILITY_CATEGORIES)[number];

export const SINGLE_SELECT_CARE_CATEGORIES = [
  'CARE_EMPLOYMENT_TYPE',
  'CARE_MILES',
  'CARE_EMERGENCY_DISTANCE',
] as const;

export const ABOUT_ME_MAX = 5000;
export const EXPLANATION_MAX = 2000;

export function isCareAvailabilityCategory(
  value: string,
): value is CareAvailabilityCategory {
  return (CARE_AVAILABILITY_CATEGORIES as readonly string[]).includes(value);
}
