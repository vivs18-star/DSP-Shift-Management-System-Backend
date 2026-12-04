import {
  actionCenterNotificationChannel,
  extractActionItemIdFromChannel,
  extractActionItemIdFromMessage,
  stripActionCenterDeepLink,
  withActionCenterDeepLink,
} from './action-center-notification-deep-link.util';

describe('action-center-notification-deep-link.util', () => {
  const actionItemId = '11111111-2222-3333-4444-555555555555';

  it('appends a deep-link marker and extracts it back', () => {
    const message = withActionCenterDeepLink(
      'A new Action Center alert is available for review.',
      actionItemId,
    );

    expect(extractActionItemIdFromMessage(message)).toBe(actionItemId);
    expect(stripActionCenterDeepLink(message)).toBe(
      'A new Action Center alert is available for review.',
    );
  });

  it('is idempotent when appending twice', () => {
    const once = withActionCenterDeepLink('Hello', actionItemId);
    const twice = withActionCenterDeepLink(once, actionItemId);

    expect(extractActionItemIdFromMessage(twice)).toBe(actionItemId);
    expect(stripActionCenterDeepLink(twice)).toBe('Hello');
  });

  it('returns null when no marker is present', () => {
    expect(extractActionItemIdFromMessage('plain message')).toBeNull();
    expect(extractActionItemIdFromMessage(null)).toBeNull();
  });

  it('encodes and extracts action item id from channel', () => {
    expect(actionCenterNotificationChannel(actionItemId)).toBe(
      `ac:${actionItemId}`,
    );
    expect(
      extractActionItemIdFromChannel(
        actionCenterNotificationChannel(actionItemId),
      ),
    ).toBe(actionItemId);
    expect(extractActionItemIdFromChannel('IN_APP')).toBeNull();
  });
});
