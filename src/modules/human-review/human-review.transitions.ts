import {
  HumanReviewAction,
  HumanReviewStatus,
} from './entities/human-review-item.entity';

/** Statuses in which an item still waits for a human decision. */
export const OPEN_REVIEW_STATUSES: readonly HumanReviewStatus[] = [
  HumanReviewStatus.PENDING,
  HumanReviewStatus.IN_REVIEW,
  HumanReviewStatus.ESCALATED,
];

/** Statuses that end the review; no further action is possible. */
export const FINAL_REVIEW_STATUSES: readonly HumanReviewStatus[] = [
  HumanReviewStatus.APPROVED,
  HumanReviewStatus.REJECTED,
  HumanReviewStatus.CANCELLED,
];

/** Review actions a reviewer can take on an existing item. */
export type ReviewTransitionAction =
  | HumanReviewAction.ASSIGNED
  | HumanReviewAction.STARTED
  | HumanReviewAction.ESCALATED
  | HumanReviewAction.APPROVED
  | HumanReviewAction.REJECTED
  | HumanReviewAction.CANCELLED;

const ALLOWED_FROM: Record<
  ReviewTransitionAction,
  readonly HumanReviewStatus[]
> = {
  [HumanReviewAction.ASSIGNED]: OPEN_REVIEW_STATUSES,
  [HumanReviewAction.STARTED]: [
    HumanReviewStatus.PENDING,
    HumanReviewStatus.ESCALATED,
  ],
  [HumanReviewAction.ESCALATED]: [
    HumanReviewStatus.PENDING,
    HumanReviewStatus.IN_REVIEW,
  ],
  [HumanReviewAction.APPROVED]: OPEN_REVIEW_STATUSES,
  [HumanReviewAction.REJECTED]: OPEN_REVIEW_STATUSES,
  [HumanReviewAction.CANCELLED]: OPEN_REVIEW_STATUSES,
};

/** Actions that require a written note from the reviewer. */
export const NOTE_REQUIRED_ACTIONS: readonly ReviewTransitionAction[] = [
  HumanReviewAction.REJECTED,
  HumanReviewAction.ESCALATED,
];

/** Actions that record a final decision (decidedBy / decidedAt). */
export const DECISION_ACTIONS: readonly ReviewTransitionAction[] = [
  HumanReviewAction.APPROVED,
  HumanReviewAction.REJECTED,
  HumanReviewAction.CANCELLED,
];

export function canTransition(
  from: HumanReviewStatus,
  action: ReviewTransitionAction,
): boolean {
  return ALLOWED_FROM[action].includes(from);
}

/**
 * Status an item ends up in after `action`. Assigning keeps the current
 * status; every other action moves it to its own status.
 */
export function nextStatus(
  from: HumanReviewStatus,
  action: ReviewTransitionAction,
): HumanReviewStatus {
  switch (action) {
    case HumanReviewAction.ASSIGNED:
      return from;
    case HumanReviewAction.STARTED:
      return HumanReviewStatus.IN_REVIEW;
    case HumanReviewAction.ESCALATED:
      return HumanReviewStatus.ESCALATED;
    case HumanReviewAction.APPROVED:
      return HumanReviewStatus.APPROVED;
    case HumanReviewAction.REJECTED:
      return HumanReviewStatus.REJECTED;
    case HumanReviewAction.CANCELLED:
      return HumanReviewStatus.CANCELLED;
  }
}
