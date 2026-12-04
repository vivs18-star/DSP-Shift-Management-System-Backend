import {
  extractSupportTicketIdFromChannel,
  extractSupportTicketIdFromMessage,
  stripSupportTicketDeepLink,
  supportTicketNotificationChannel,
  withSupportTicketDeepLink,
} from './support-ticket-notification-deep-link.util';

describe('support-ticket-notification-deep-link.util', () => {
  const ticketId = '11111111-2222-3333-4444-555555555555';

  it('appends a deep-link marker and extracts it back', () => {
    const message = withSupportTicketDeepLink(
      'You were assigned technical support ticket RG-1: Subject.',
      ticketId,
    );

    expect(extractSupportTicketIdFromMessage(message)).toBe(ticketId);
    expect(stripSupportTicketDeepLink(message)).toBe(
      'You were assigned technical support ticket RG-1: Subject.',
    );
  });

  it('is idempotent when appending twice', () => {
    const once = withSupportTicketDeepLink('Hello', ticketId);
    const twice = withSupportTicketDeepLink(once, ticketId);

    expect(extractSupportTicketIdFromMessage(twice)).toBe(ticketId);
    expect(stripSupportTicketDeepLink(twice)).toBe('Hello');
  });

  it('returns null when no marker is present', () => {
    expect(extractSupportTicketIdFromMessage('plain message')).toBeNull();
    expect(extractSupportTicketIdFromMessage(null)).toBeNull();
  });

  it('encodes and extracts ticket id from channel', () => {
    expect(supportTicketNotificationChannel(ticketId)).toBe(`st:${ticketId}`);
    expect(
      extractSupportTicketIdFromChannel(
        supportTicketNotificationChannel(ticketId),
      ),
    ).toBe(ticketId);
    expect(extractSupportTicketIdFromChannel('IN_APP')).toBeNull();
  });
});
