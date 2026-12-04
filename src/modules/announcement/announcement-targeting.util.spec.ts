import {
  ANNOUNCEMENT_PRIORITY_COLOR,
  comparePriorityDesc,
  computeEngagementBuckets,
  computeEngagementBucketsFromReads,
  computeViewerLists,
  computeViewerListsFromReads,
  engagementCountsFromBuckets,
  isUserTargetedByAnnouncement,
  shouldRecordFirstOpen,
} from './announcement-targeting.util';
import { AnnouncementPriority } from './entities/announcement.entity';
import { AnnouncementTargetType } from './entities/announcement-target.entity';

describe('isUserTargetedByAnnouncement', () => {
  const recipient = { userId: 'u1', roleId: 'r1', groupIds: ['g1', 'g2'] };

  it('targets everyone when targetAllUsers is true, regardless of targets', () => {
    expect(isUserTargetedByAnnouncement(true, [], recipient)).toBe(true);
  });

  it('returns false when not org-wide and there are no targets', () => {
    expect(isUserTargetedByAnnouncement(false, [], recipient)).toBe(false);
  });

  it('matches a direct USER target', () => {
    const targets = [
      { targetType: AnnouncementTargetType.USER, targetId: 'u1' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(true);
  });

  it('does not match a USER target for a different user', () => {
    const targets = [
      { targetType: AnnouncementTargetType.USER, targetId: 'someone-else' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(false);
  });

  it('matches a ROLE target when the recipient has that role', () => {
    const targets = [
      { targetType: AnnouncementTargetType.ROLE, targetId: 'r1' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(true);
  });

  it('does not match a ROLE target for a different role', () => {
    const targets = [
      { targetType: AnnouncementTargetType.ROLE, targetId: 'r2' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(false);
  });

  it('matches a GROUP target when the recipient belongs to that group', () => {
    const targets = [
      { targetType: AnnouncementTargetType.GROUP, targetId: 'g2' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(true);
  });

  it('does not match a GROUP target the recipient does not belong to', () => {
    const targets = [
      { targetType: AnnouncementTargetType.GROUP, targetId: 'g99' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(false);
  });

  it('matches if any of several mixed targets match', () => {
    const targets = [
      { targetType: AnnouncementTargetType.USER, targetId: 'nobody' },
      { targetType: AnnouncementTargetType.ROLE, targetId: 'not-my-role' },
      { targetType: AnnouncementTargetType.GROUP, targetId: 'g1' },
    ];
    expect(isUserTargetedByAnnouncement(false, targets, recipient)).toBe(true);
  });
});

describe('comparePriorityDesc', () => {
  it('sorts IMPORTANT before MEDIUM before NORMAL', () => {
    const priorities = [
      AnnouncementPriority.NORMAL,
      AnnouncementPriority.IMPORTANT,
      AnnouncementPriority.MEDIUM,
    ];
    expect([...priorities].sort(comparePriorityDesc)).toEqual([
      AnnouncementPriority.IMPORTANT,
      AnnouncementPriority.MEDIUM,
      AnnouncementPriority.NORMAL,
    ]);
  });

  it('treats equal priorities as ties (returns 0)', () => {
    expect(
      comparePriorityDesc(
        AnnouncementPriority.MEDIUM,
        AnnouncementPriority.MEDIUM,
      ),
    ).toBe(0);
  });
});

describe('ANNOUNCEMENT_PRIORITY_COLOR', () => {
  it('maps priorities to the product-specified title colors', () => {
    expect(ANNOUNCEMENT_PRIORITY_COLOR[AnnouncementPriority.NORMAL]).toBe(
      'green',
    );
    expect(ANNOUNCEMENT_PRIORITY_COLOR[AnnouncementPriority.MEDIUM]).toBe(
      'yellow',
    );
    expect(ANNOUNCEMENT_PRIORITY_COLOR[AnnouncementPriority.IMPORTANT]).toBe(
      'red',
    );
  });
});

describe('computeViewerLists', () => {
  it('splits targeted users into opened and pending buckets', () => {
    const result = computeViewerLists(['u1', 'u2', 'u3'], ['u2']);
    expect(result).toEqual({ opened: ['u2'], pending: ['u1', 'u3'] });
  });

  it('returns all pending when nobody has opened it', () => {
    const result = computeViewerLists(['u1', 'u2'], []);
    expect(result).toEqual({ opened: [], pending: ['u1', 'u2'] });
  });

  it('returns all opened when everybody has opened it', () => {
    const result = computeViewerLists(['u1', 'u2'], ['u1', 'u2']);
    expect(result).toEqual({ opened: ['u1', 'u2'], pending: [] });
  });

  it('ignores opened ids that are not in the targeted list', () => {
    const result = computeViewerLists(['u1'], ['u1', 'someone-not-targeted']);
    expect(result).toEqual({ opened: ['u1'], pending: [] });
  });

  it('returns empty buckets for an empty targeted list', () => {
    expect(computeViewerLists([], ['u1'])).toEqual({ opened: [], pending: [] });
  });
});

describe('computeViewerListsFromReads', () => {
  it('uses acknowledgedAt when requireAcknowledgement is true', () => {
    const reads = [
      { userId: 'u1', openedAt: new Date('2026-01-01'), acknowledgedAt: null },
      {
        userId: 'u2',
        openedAt: new Date('2026-01-01'),
        acknowledgedAt: new Date('2026-01-02'),
      },
    ];
    const result = computeViewerListsFromReads(['u1', 'u2', 'u3'], reads, true);
    expect(result).toEqual({ opened: ['u2'], pending: ['u1', 'u3'] });
  });

  it('falls back to openedAt when requireAcknowledgement is false', () => {
    const reads = [
      { userId: 'u1', openedAt: new Date('2026-01-01'), acknowledgedAt: null },
      { userId: 'u2', openedAt: null, acknowledgedAt: new Date('2026-01-02') },
    ];
    const result = computeViewerListsFromReads(['u1', 'u2'], reads, false);
    expect(result).toEqual({ opened: ['u1'], pending: ['u2'] });
  });
});

describe('computeEngagementBucketsFromReads', () => {
  it('treats unacknowledged users as not opened when acknowledgement is required', () => {
    const reads = [
      { userId: 'u1', openedAt: new Date('2026-01-01'), acknowledgedAt: null },
      {
        userId: 'u2',
        openedAt: new Date('2026-01-01'),
        acknowledgedAt: new Date('2026-01-02'),
      },
    ];
    const buckets = computeEngagementBucketsFromReads(
      ['u1', 'u2', 'u3'],
      reads,
      { u2: 'HEART' },
      true,
    );

    expect(buckets.notOpened).toEqual(['u1', 'u3']);
    expect(buckets.noResponse).toEqual([]);
    expect(buckets.reactions.get('HEART')).toEqual(['u2']);
  });
});

describe('shouldRecordFirstOpen', () => {
  it('returns true when there is no existing read receipt', () => {
    expect(shouldRecordFirstOpen(null)).toBe(true);
    expect(shouldRecordFirstOpen(undefined)).toBe(true);
  });

  it('returns false when a read receipt already exists (first-open-wins)', () => {
    expect(shouldRecordFirstOpen(new Date('2026-01-01'))).toBe(false);
  });
});

describe('computeEngagementBuckets', () => {
  it('splits targeted users into not-opened, no-response, and reaction buckets', () => {
    const buckets = computeEngagementBuckets(
      ['u1', 'u2', 'u3', 'u4', 'u5'],
      ['u2', 'u3', 'u4'],
      {
        u2: 'HEART',
        u3: 'HEART',
        u4: 'THUMBS_UP',
      },
    );

    expect(buckets.notOpened).toEqual(['u1', 'u5']);
    expect(buckets.noResponse).toEqual([]);
    expect(buckets.reactions.get('HEART')).toEqual(['u2', 'u3']);
    expect(buckets.reactions.get('THUMBS_UP')).toEqual(['u4']);
  });

  it('places opened users without reactions in no-response', () => {
    const buckets = computeEngagementBuckets(
      ['u1', 'u2', 'u3'],
      ['u1', 'u2'],
      {},
    );

    expect(buckets.notOpened).toEqual(['u3']);
    expect(buckets.noResponse).toEqual(['u1', 'u2']);
    expect(buckets.reactions.size).toBe(0);
  });
});

describe('engagementCountsFromBuckets', () => {
  it('derives summary counts from engagement buckets', () => {
    const buckets = computeEngagementBuckets(
      ['u1', 'u2', 'u3', 'u4'],
      ['u2', 'u3'],
      { u2: 'HEART' },
    );
    const counts = engagementCountsFromBuckets(
      ['u1', 'u2', 'u3', 'u4'],
      buckets,
    );

    expect(counts).toEqual({
      targetedCount: 4,
      notOpenedCount: 2,
      noResponseCount: 1,
      reactionBreakdown: [{ emoji: 'HEART', count: 1 }],
    });
  });
});
