/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { AnnouncementPriority } from './entities/announcement.entity';
import { AnnouncementTargetType } from './entities/announcement-target.entity';

export interface AnnouncementTargetRow {
  targetType: AnnouncementTargetType;
  targetId: string;
}

export interface AnnouncementRecipientContext {
  userId: string;
  roleId: string;
  groupIds: string[];
}

/**
 * Determines whether a given user is a recipient of an announcement, given its
 * `targetAllUsers` flag and explicit USER/ROLE/GROUP target rows.
 * Pure — no DB access, safe to unit test directly.
 */
export function isUserTargetedByAnnouncement(
  targetAllUsers: boolean,
  targets: AnnouncementTargetRow[],
  recipient: AnnouncementRecipientContext,
): boolean {
  if (targetAllUsers) return true;
  if (!targets?.length) return false;

  return targets.some((target) => {
    switch (target.targetType) {
      case AnnouncementTargetType.USER:
        return target.targetId === recipient.userId;
      case AnnouncementTargetType.ROLE:
        return target.targetId === recipient.roleId;
      case AnnouncementTargetType.GROUP:
        return recipient.groupIds.includes(target.targetId);
      default:
        return false;
    }
  });
}

const PRIORITY_WEIGHT: Record<AnnouncementPriority, number> = {
  [AnnouncementPriority.IMPORTANT]: 3,
  [AnnouncementPriority.MEDIUM]: 2,
  [AnnouncementPriority.NORMAL]: 1,
};

/** Sort comparator — highest priority first. Use as the primary key before a createdAt tiebreak. */
export function comparePriorityDesc(
  a: AnnouncementPriority,
  b: AnnouncementPriority,
): number {
  return (PRIORITY_WEIGHT[b] ?? 0) - (PRIORITY_WEIGHT[a] ?? 0);
}

/** Title color per product spec: Normal=Green, Medium=Yellow, Important=Red. */
export const ANNOUNCEMENT_PRIORITY_COLOR: Record<
  AnnouncementPriority,
  'green' | 'yellow' | 'red'
> = {
  [AnnouncementPriority.NORMAL]: 'green',
  [AnnouncementPriority.MEDIUM]: 'yellow',
  [AnnouncementPriority.IMPORTANT]: 'red',
};

export interface ViewerListsResult {
  opened: string[];
  pending: string[];
}

export interface AnnouncementReadReceipt {
  userId: string;
  openedAt?: Date | null;
  acknowledgedAt?: Date | null;
}

/**
 * Splits targeted users into opened/acknowledged vs pending buckets.
 * When `requireAcknowledgement` is true, `acknowledgedAt` determines the opened bucket.
 */
export function computeViewerListsFromReads(
  targetedUserIds: string[],
  reads: AnnouncementReadReceipt[],
  requireAcknowledgement = false,
): ViewerListsResult {
  const readByUserId = new Map(reads.map((read) => [read.userId, read]));
  const opened: string[] = [];
  const pending: string[] = [];

  for (const userId of targetedUserIds) {
    const read = readByUserId.get(userId);
    const isSatisfied = requireAcknowledgement
      ? Boolean(read?.acknowledgedAt)
      : Boolean(read?.openedAt);
    if (isSatisfied) {
      opened.push(userId);
    } else {
      pending.push(userId);
    }
  }

  return { opened, pending };
}

/**
 * Splits a targeted-user-id list into "opened" / "pending" buckets given the set of
 * user ids that already have a read receipt. Pure — caller resolves both lists from DB first.
 */
export function computeViewerLists(
  targetedUserIds: string[],
  openedUserIds: Iterable<string>,
): ViewerListsResult {
  const openedSet = new Set(openedUserIds);
  const opened: string[] = [];
  const pending: string[] = [];

  for (const userId of targetedUserIds) {
    if (openedSet.has(userId)) {
      opened.push(userId);
    } else {
      pending.push(userId);
    }
  }

  return { opened, pending };
}

export interface EngagementBuckets {
  notOpened: string[];
  noResponse: string[];
  /** emoji → targeted user ids who reacted with that emoji */
  reactions: Map<string, string[]>;
}

export interface EngagementCounts {
  targetedCount: number;
  notOpenedCount: number;
  noResponseCount: number;
  reactionBreakdown: { emoji: string; count: number }[];
}

/**
 * Splits targeted users into not-opened, opened-without-reaction, and per-emoji reaction buckets.
 * Pure — caller loads reads/reactions from DB first.
 */
export function computeEngagementBuckets(
  targetedUserIds: string[],
  openedUserIds: Iterable<string>,
  reactionsByUserId: ReadonlyMap<string, string> | Record<string, string>,
): EngagementBuckets {
  const openedSet = new Set(openedUserIds);
  const reactionMap =
    reactionsByUserId instanceof Map
      ? reactionsByUserId
      : new Map(Object.entries(reactionsByUserId));

  const notOpened: string[] = [];
  const noResponse: string[] = [];
  const reactions = new Map<string, string[]>();

  for (const userId of targetedUserIds) {
    if (!openedSet.has(userId)) {
      notOpened.push(userId);
      continue;
    }

    const emoji = reactionMap.get(userId);
    if (!emoji) {
      noResponse.push(userId);
      continue;
    }

    const bucket = reactions.get(emoji) ?? [];
    bucket.push(userId);
    reactions.set(emoji, bucket);
  }

  return { notOpened, noResponse, reactions };
}

export function computeEngagementBucketsFromReads(
  targetedUserIds: string[],
  reads: AnnouncementReadReceipt[],
  reactionsByUserId: ReadonlyMap<string, string> | Record<string, string>,
  requireAcknowledgement = false,
): EngagementBuckets {
  const readByUserId = new Map(reads.map((read) => [read.userId, read]));
  const reactionMap =
    reactionsByUserId instanceof Map
      ? reactionsByUserId
      : new Map(Object.entries(reactionsByUserId));

  const notOpened: string[] = [];
  const noResponse: string[] = [];
  const reactions = new Map<string, string[]>();

  for (const userId of targetedUserIds) {
    const read = readByUserId.get(userId);
    const isSatisfied = requireAcknowledgement
      ? Boolean(read?.acknowledgedAt)
      : Boolean(read?.openedAt);

    if (!isSatisfied) {
      notOpened.push(userId);
      continue;
    }

    const emoji = reactionMap.get(userId);
    if (!emoji) {
      noResponse.push(userId);
      continue;
    }

    const bucket = reactions.get(emoji) ?? [];
    bucket.push(userId);
    reactions.set(emoji, bucket);
  }

  return { notOpened, noResponse, reactions };
}

export function engagementCountsFromBuckets(
  targetedUserIds: string[],
  buckets: EngagementBuckets,
): EngagementCounts {
  const reactionBreakdown = [...buckets.reactions.entries()]
    .map(([emoji, users]) => ({ emoji, count: users.length }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);

  return {
    targetedCount: targetedUserIds.length,
    notOpenedCount: buckets.notOpened.length,
    noResponseCount: buckets.noResponse.length,
    reactionBreakdown,
  };
}

/** First-open-wins: only record `openedAt` if the user has no existing read receipt. */
export function shouldRecordFirstOpen(
  existingOpenedAt: Date | null | undefined,
): boolean {
  return !existingOpenedAt;
}
