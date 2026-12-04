import { EventTargetType } from './entities/event-target.entity';

export interface EventTargetRow {
  targetType: EventTargetType;
  targetId: string;
}

export interface EventRecipientContext {
  userId: string;
  roleId: string;
  groupIds: string[];
}

/**
 * Determines whether a given user is a recipient of an event, given its
 * `targetAllUsers` flag and explicit USER/ROLE/GROUP target rows.
 * Pure — no DB access, safe to unit test directly.
 */
export function isUserTargetedByEvent(
  targetAllUsers: boolean,
  targets: EventTargetRow[],
  recipient: EventRecipientContext,
): boolean {
  if (targetAllUsers) return true;
  if (!targets?.length) return false;

  return targets.some((target) => {
    switch (target.targetType) {
      case EventTargetType.USER:
        return target.targetId === recipient.userId;
      case EventTargetType.ROLE:
        return target.targetId === recipient.roleId;
      case EventTargetType.GROUP:
        return recipient.groupIds.includes(target.targetId);
      default:
        return false;
    }
  });
}

/** Escape text for ICS property values (RFC 5545). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\n');
}

/** Format a Date as UTC ICS timestamp: YYYYMMDDTHHMMSSZ */
export function formatIcsDateUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** Format a Date as all-day ICS date: YYYYMMDD (UTC calendar date of the instant). */
export function formatIcsDateOnly(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

/**
 * All-day ICS range: DTEND is exclusive (RFC 5545).
 * Prefer storing all-day instants at UTC noon so the calendar day is stable.
 */
export function buildAllDayIcsDateRange(
  startsAt: Date,
  endsAt: Date,
): { startDay: string; endExclusiveDay: string } {
  const startDay = formatIcsDateOnly(startsAt);
  const endExclusive = new Date(
    Date.UTC(
      endsAt.getUTCFullYear(),
      endsAt.getUTCMonth(),
      endsAt.getUTCDate() + 1,
    ),
  );
  return {
    startDay,
    endExclusiveDay: formatIcsDateOnly(endExclusive),
  };
}
