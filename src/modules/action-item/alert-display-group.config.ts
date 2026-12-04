import { AlertType } from './entities/action-item.entity';

export enum AlertDisplayGroup {
  INCIDENT_OCCURRED = 'INCIDENT_OCCURRED',
  SHIFT_FORMS = 'SHIFT_FORMS',
  ADD_GEOFENCE = 'ADD_GEOFENCE',
  NEW_BEHAVIOR = 'NEW_BEHAVIOR',
  TWO_TO_ONE_DISCREPANCY = 'TWO_TO_ONE_DISCREPANCY',
}

export const ALERT_DISPLAY_GROUP_ORDER: AlertDisplayGroup[] = [
  AlertDisplayGroup.INCIDENT_OCCURRED,
  AlertDisplayGroup.SHIFT_FORMS,
  AlertDisplayGroup.ADD_GEOFENCE,
  AlertDisplayGroup.NEW_BEHAVIOR,
  AlertDisplayGroup.TWO_TO_ONE_DISCREPANCY,
];

export const ALERT_TYPES_BY_DISPLAY_GROUP: Record<
  AlertDisplayGroup,
  AlertType[]
> = {
  [AlertDisplayGroup.INCIDENT_OCCURRED]: [
    AlertType.AI_INCIDENT_DETECTED,
    AlertType.MANUAL_INCIDENT_REPORTED,
    AlertType.INCIDENT_KEYWORD_DETECTED,
  ],
  [AlertDisplayGroup.SHIFT_FORMS]: [AlertType.SHIFT_FORM_SUBMISSION],
  [AlertDisplayGroup.ADD_GEOFENCE]: [AlertType.GEOFENCE_SUGGESTION],
  [AlertDisplayGroup.NEW_BEHAVIOR]: [AlertType.NEW_BEHAVIOR_PRESENTED],
  [AlertDisplayGroup.TWO_TO_ONE_DISCREPANCY]: [
    AlertType.TWO_TO_ONE_DISCREPANCY,
  ],
};

export function alertTypesForDisplayGroup(
  group: AlertDisplayGroup,
): AlertType[] {
  return ALERT_TYPES_BY_DISPLAY_GROUP[group] ?? [];
}
