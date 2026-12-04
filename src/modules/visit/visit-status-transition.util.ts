import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';

/** Every status a visit may hold. Used by the DTO's @IsIn check. */
export const ALL_SHIFT_STATUSES = Object.values(SHIFT_STATUS);

/**
 * MED-BUG-06: statuses the generic edit endpoint (`PUT /visit/:id`, offline
 * sync) may set. APPROVED and REJECTED are billing decisions with their own
 * endpoints (approve / reject / reopen), so a client can never set them here.
 */
export const CLIENT_SETTABLE_SHIFT_STATUSES = [
  SHIFT_STATUS.DRAFT,
  SHIFT_STATUS.SCHEDULED,
  SHIFT_STATUS.PENDING_CLOCKIN,
  SHIFT_STATUS.RUNNING,
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.CANCELLED,
  SHIFT_STATUS.IN_REVIEW,
];

/**
 * Status changes the generic edit path allows, keyed by the current status.
 * Keeping the same status is always allowed (an ordinary field edit).
 * APPROVED has no entry: it is locked until an admin reopens it.
 */
export const SHIFT_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  [SHIFT_STATUS.SCHEDULED]: [
    SHIFT_STATUS.DRAFT,
    SHIFT_STATUS.PENDING_CLOCKIN,
    SHIFT_STATUS.RUNNING,
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.CANCELLED,
  ],
  [SHIFT_STATUS.DRAFT]: [
    SHIFT_STATUS.SCHEDULED,
    SHIFT_STATUS.PENDING_CLOCKIN,
    SHIFT_STATUS.RUNNING,
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.CANCELLED,
  ],
  [SHIFT_STATUS.PENDING_CLOCKIN]: [
    SHIFT_STATUS.RUNNING,
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.CANCELLED,
    SHIFT_STATUS.DRAFT,
  ],
  [SHIFT_STATUS.RUNNING]: [
    SHIFT_STATUS.PENDING_CLOCKIN,
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.CANCELLED,
    SHIFT_STATUS.DRAFT,
  ],
  [SHIFT_STATUS.COMPLETED]: [
    SHIFT_STATUS.IN_REVIEW,
    SHIFT_STATUS.RUNNING,
    SHIFT_STATUS.DRAFT,
    SHIFT_STATUS.CANCELLED,
  ],
  [SHIFT_STATUS.IN_REVIEW]: [SHIFT_STATUS.COMPLETED, SHIFT_STATUS.RUNNING],
  [SHIFT_STATUS.REJECTED]: [
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.IN_REVIEW,
    SHIFT_STATUS.RUNNING,
  ],
  // An auto-cancelled (48h) shift can still be corrected and resubmitted.
  [SHIFT_STATUS.CANCELLED]: [
    SHIFT_STATUS.COMPLETED,
    SHIFT_STATUS.SCHEDULED,
    SHIFT_STATUS.DRAFT,
  ],
  [SHIFT_STATUS.APPROVED]: [],
};

/**
 * Throws when the generic edit path may not move a visit from `current` to
 * `requested`. An undefined `requested` means the status is not being changed.
 */
export function assertShiftEditAllowed(
  current: string,
  requested: string | undefined | null,
): void {
  if (current === SHIFT_STATUS.APPROVED) {
    throw new BadRequestException(
      'This shift has been approved for billing and can no longer be edited. An administrator must reopen it first.',
    );
  }
  if (requested == null || requested === current) return;
  if (!CLIENT_SETTABLE_SHIFT_STATUSES.includes(requested)) {
    throw new BadRequestException(
      `Shift status cannot be set to ${requested} here.`,
    );
  }
  const allowed = SHIFT_STATUS_TRANSITIONS[current];
  // Unknown legacy statuses are not blocked; only known transitions are checked.
  if (allowed && !allowed.includes(requested)) {
    throw new BadRequestException(
      `A ${current} shift cannot be changed to ${requested}.`,
    );
  }
}
