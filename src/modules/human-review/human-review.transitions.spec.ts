import {
  HumanReviewAction,
  HumanReviewStatus,
} from './entities/human-review-item.entity';
import { canTransition, nextStatus } from './human-review.transitions';

describe('human review transitions', () => {
  it('allows approving and rejecting any open item', () => {
    for (const from of [
      HumanReviewStatus.PENDING,
      HumanReviewStatus.IN_REVIEW,
      HumanReviewStatus.ESCALATED,
    ]) {
      expect(canTransition(from, HumanReviewAction.APPROVED)).toBe(true);
      expect(canTransition(from, HumanReviewAction.REJECTED)).toBe(true);
    }
  });

  it('blocks every action on a final item', () => {
    const actions = [
      HumanReviewAction.ASSIGNED,
      HumanReviewAction.STARTED,
      HumanReviewAction.ESCALATED,
      HumanReviewAction.APPROVED,
      HumanReviewAction.REJECTED,
      HumanReviewAction.CANCELLED,
    ] as const;
    for (const from of [
      HumanReviewStatus.APPROVED,
      HumanReviewStatus.REJECTED,
      HumanReviewStatus.CANCELLED,
    ]) {
      for (const action of actions) {
        expect(canTransition(from, action)).toBe(false);
      }
    }
  });

  it('does not escalate an already escalated item', () => {
    expect(
      canTransition(HumanReviewStatus.ESCALATED, HumanReviewAction.ESCALATED),
    ).toBe(false);
  });

  it('keeps the status on assignment and moves it on decisions', () => {
    expect(
      nextStatus(HumanReviewStatus.IN_REVIEW, HumanReviewAction.ASSIGNED),
    ).toBe(HumanReviewStatus.IN_REVIEW);
    expect(
      nextStatus(HumanReviewStatus.PENDING, HumanReviewAction.STARTED),
    ).toBe(HumanReviewStatus.IN_REVIEW);
    expect(
      nextStatus(HumanReviewStatus.PENDING, HumanReviewAction.APPROVED),
    ).toBe(HumanReviewStatus.APPROVED);
    expect(
      nextStatus(HumanReviewStatus.IN_REVIEW, HumanReviewAction.REJECTED),
    ).toBe(HumanReviewStatus.REJECTED);
  });
});
