import {
  escapeIcsText,
  formatIcsDateUtc,
  buildAllDayIcsDateRange,
  isUserTargetedByEvent,
} from './event-targeting.util';
import { EventTargetType } from './entities/event-target.entity';

describe('isUserTargetedByEvent', () => {
  const recipient = {
    userId: 'user-1',
    roleId: 'role-1',
    groupIds: ['group-1'],
  };

  it('returns true when targetAllUsers is set', () => {
    expect(isUserTargetedByEvent(true, [], recipient)).toBe(true);
  });

  it('matches USER targets', () => {
    expect(
      isUserTargetedByEvent(
        false,
        [{ targetType: EventTargetType.USER, targetId: 'user-1' }],
        recipient,
      ),
    ).toBe(true);
  });

  it('matches ROLE targets', () => {
    expect(
      isUserTargetedByEvent(
        false,
        [{ targetType: EventTargetType.ROLE, targetId: 'role-1' }],
        recipient,
      ),
    ).toBe(true);
  });

  it('matches GROUP targets', () => {
    expect(
      isUserTargetedByEvent(
        false,
        [{ targetType: EventTargetType.GROUP, targetId: 'group-1' }],
        recipient,
      ),
    ).toBe(true);
  });

  it('returns false when not targeted', () => {
    expect(
      isUserTargetedByEvent(
        false,
        [{ targetType: EventTargetType.USER, targetId: 'other' }],
        recipient,
      ),
    ).toBe(false);
  });
});

describe('ICS helpers', () => {
  it('escapes ICS text', () => {
    expect(escapeIcsText('a;b,c\nd')).toBe('a\\;b\\,c\\nd');
  });

  it('formats UTC timestamps', () => {
    const d = new Date(Date.UTC(2026, 7, 3, 12, 0, 0));
    expect(formatIcsDateUtc(d)).toBe('20260803T120000Z');
  });

  it('builds exclusive all-day ICS range for a single day at UTC noon', () => {
    const start = new Date('2026-08-05T12:00:00.000Z');
    const end = new Date('2026-08-05T12:00:00.000Z');
    expect(buildAllDayIcsDateRange(start, end)).toEqual({
      startDay: '20260805',
      endExclusiveDay: '20260806',
    });
  });

  it('builds exclusive all-day ICS range for a multi-day event', () => {
    const start = new Date('2026-08-05T12:00:00.000Z');
    const end = new Date('2026-08-06T12:00:00.000Z');
    expect(buildAllDayIcsDateRange(start, end)).toEqual({
      startDay: '20260805',
      endExclusiveDay: '20260807',
    });
  });
});
