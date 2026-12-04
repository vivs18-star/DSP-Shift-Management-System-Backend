import { AlertType, ActionItemPriority } from './entities/action-item.entity';

export interface AlertTypeConfig {
  alertType: AlertType;
  defaultTitle: string;
  defaultPriority: ActionItemPriority;
  /** Minutes after scheduled_start_at or visit end before alerting. Optional. */
  thresholdMinutes?: number;
  /** Minutes before scheduled start before alerting (early clock-in). Optional. */
  earlyThresholdMinutes?: number;
  /** Minutes after scheduled start before alerting (late clock-in). Optional. */
  lateThresholdMinutes?: number;
}

export const ALERT_TYPE_CONFIGS: Record<AlertType, AlertTypeConfig> = {
  [AlertType.MISSING_CLOCK_OUT]: {
    alertType: AlertType.MISSING_CLOCK_OUT,
    defaultTitle: 'Missing Clock Out',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: 30,
  },
  [AlertType.GEO_FENCE_VIOLATION]: {
    alertType: AlertType.GEO_FENCE_VIOLATION,
    defaultTitle: 'GEO Fence Violation',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.GEOFENCE_SUGGESTION]: {
    alertType: AlertType.GEOFENCE_SUGGESTION,
    defaultTitle: 'Add Geofence Here?',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.START_TIME_DEVIATION]: {
    alertType: AlertType.START_TIME_DEVIATION,
    defaultTitle: 'Shift Start Time Deviation',
    defaultPriority: ActionItemPriority.MEDIUM,
    earlyThresholdMinutes: 5,
    lateThresholdMinutes: 15,
  },
  [AlertType.END_TIME_DEVIATION]: {
    alertType: AlertType.END_TIME_DEVIATION,
    defaultTitle: 'Shift End Time Deviation',
    defaultPriority: ActionItemPriority.MEDIUM,
    earlyThresholdMinutes: 15,
    lateThresholdMinutes: 15,
  },
  [AlertType.CARE_PLAN_VERSION_UPDATED]: {
    alertType: AlertType.CARE_PLAN_VERSION_UPDATED,
    defaultTitle: 'Care Plan Update Required',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.CARE_PLAN_RENEWAL_DUE]: {
    alertType: AlertType.CARE_PLAN_RENEWAL_DUE,
    defaultTitle: 'Care Plan Renewal Required',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.SHIFT_DOCUMENTATION_INCOMPLETE]: {
    alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
    defaultTitle: 'Shift Documentation Incomplete',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.SHIFT_TIME_OVERLAP]: {
    alertType: AlertType.SHIFT_TIME_OVERLAP,
    defaultTitle: 'Shift Time Overlap',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.WORKFLOW_GENERATED]: {
    alertType: AlertType.WORKFLOW_GENERATED,
    defaultTitle: 'Workflow Task',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.AI_INCIDENT_DETECTED]: {
    alertType: AlertType.AI_INCIDENT_DETECTED,
    defaultTitle: 'AI Incident Detected',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.MANUAL_INCIDENT_REPORTED]: {
    alertType: AlertType.MANUAL_INCIDENT_REPORTED,
    defaultTitle: 'Incident Reported',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.INCIDENT_KEYWORD_DETECTED]: {
    alertType: AlertType.INCIDENT_KEYWORD_DETECTED,
    defaultTitle: 'Potential Incident Detected',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.LONG_SHIFT_CLOCK_OUT]: {
    alertType: AlertType.LONG_SHIFT_CLOCK_OUT,
    defaultTitle: 'Long Shift — Clock Out Needed',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: 17 * 60,
  },
  [AlertType.CLOCK_OUT_REMINDER]: {
    alertType: AlertType.CLOCK_OUT_REMINDER,
    defaultTitle: 'Did you forget to clock out?',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.BLACKOUT_EXCEPTION_REQUEST]: {
    alertType: AlertType.BLACKOUT_EXCEPTION_REQUEST,
    defaultTitle: 'Blackout Clock-In Exception Request',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.MILEAGE_CLAIM_SUBMITTED]: {
    alertType: AlertType.MILEAGE_CLAIM_SUBMITTED,
    defaultTitle: 'Mileage Claim Submitted',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.CLOCKOUT_TIME_CHANGE_REQUEST]: {
    alertType: AlertType.CLOCKOUT_TIME_CHANGE_REQUEST,
    defaultTitle: 'Clock-Out Time Change Request',
    defaultPriority: ActionItemPriority.MEDIUM,
    thresholdMinutes: undefined,
  },
  [AlertType.TWO_TO_ONE_DISCREPANCY]: {
    alertType: AlertType.TWO_TO_ONE_DISCREPANCY,
    defaultTitle: '2-1 discrepancy. Please see attached.',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.NEW_BEHAVIOR_PRESENTED]: {
    alertType: AlertType.NEW_BEHAVIOR_PRESENTED,
    defaultTitle: 'New Behavior Presented',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.SHIFT_FORM_SUBMISSION]: {
    alertType: AlertType.SHIFT_FORM_SUBMISSION,
    defaultTitle: 'Shift forms',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
  [AlertType.EMERGENCY_BUTTON_ACTIVATED]: {
    alertType: AlertType.EMERGENCY_BUTTON_ACTIVATED,
    defaultTitle: 'Emergency Button Activated',
    defaultPriority: ActionItemPriority.HIGH,
    thresholdMinutes: undefined,
  },
};
