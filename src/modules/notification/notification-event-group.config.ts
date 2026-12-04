import { NotificatinEvent } from './types';

/**
 * Stable display order for notification List-view buckets (by event_type).
 * Unknown / legacy events still appear via OTHER when present in data.
 */
export const NOTIFICATION_EVENT_GROUP_ORDER: NotificatinEvent[] = [
  NotificatinEvent.ACTION_CENTER_UPDATE,
  NotificatinEvent.SHIFT_TIME_OVERLAP,
  NotificatinEvent.TWO_TO_ONE_DISCREPANCY,
  NotificatinEvent.TWO_TO_ONE_CONFIRM_REQUEST,
  NotificatinEvent.TWO_TO_ONE_STILL_CLOCKED_IN,
  NotificatinEvent.SHIFT_IS_RUNNING,
  NotificatinEvent.LONG_SHIFT_CLOCK_OUT,
  NotificatinEvent.CLOCK_OUT_REMINDER,
  NotificatinEvent.REMAINING_HOURS_ALERT,
  NotificatinEvent.SHIFT_HANDOFF_AVAILABLE,
  NotificatinEvent.CLIENT_ASSIGNED,
  NotificatinEvent.FORM_ASSIGNED,
  NotificatinEvent.CARE_PLAN_VERSION_UPDATED,
  NotificatinEvent.CLIENT_CARE_CHANGE_ACK_REQUIRED,
  NotificatinEvent.CARE_PLAN_RENEWAL_DUE,
  NotificatinEvent.TASK_LIFECYCLE,
  NotificatinEvent.WORKFLOW_NOTIFICATION,
  NotificatinEvent.SUPPORT_TICKET_UPDATE,
  NotificatinEvent.CLIENT_CHECKLIST_READY,
  NotificatinEvent.HUMAN_REVIEW_UPDATE,
  NotificatinEvent.DOCUMENT_VALIDATION_REVIEW,
];

export const KNOWN_NOTIFICATION_EVENTS = new Set<string>(
  Object.values(NotificatinEvent),
);

/** Legacy client-side event stored during active shift tracking (not in NotificatinEvent enum). */
export const LEGACY_SHIFT_RUNNING_REMINDER_EVENT = 'SHIFT_RUNNING_REMINDER';

/**
 * DB event_type values that belong to a List-view bucket when drilling down.
 * Bucket summaries merge legacy + canonical types; list queries must match both.
 */
export function dbEventTypesForBucketFilter(
  bucket: NotificatinEvent,
): string[] {
  if (bucket === NotificatinEvent.SHIFT_IS_RUNNING) {
    return [
      NotificatinEvent.SHIFT_IS_RUNNING,
      LEGACY_SHIFT_RUNNING_REMINDER_EVENT,
    ];
  }
  return [bucket];
}
