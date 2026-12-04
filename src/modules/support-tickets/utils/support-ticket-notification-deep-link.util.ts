const SUPPORT_TICKET_DEEP_LINK_RE =
  /<!--rg-ticket:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-->/i;

const SUPPORT_TICKET_CHANNEL_RE =
  /^st:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Channel value that survives translation (unlike message body markers). */
export function supportTicketNotificationChannel(ticketId: string): string {
  return `st:${ticketId}`;
}

/** Append a machine-readable ticket id marker used as a fallback deep-link. */
export function withSupportTicketDeepLink(
  message: string,
  ticketId: string,
): string {
  const cleaned = stripSupportTicketDeepLink(message);
  return `${cleaned} <!--rg-ticket:${ticketId}-->`;
}

export function stripSupportTicketDeepLink(message: string): string {
  return message.replace(SUPPORT_TICKET_DEEP_LINK_RE, '').trimEnd();
}

export function extractSupportTicketIdFromMessage(
  message: string | null | undefined,
): string | null {
  if (!message) {
    return null;
  }
  const match = message.match(SUPPORT_TICKET_DEEP_LINK_RE);
  return match?.[1] ?? null;
}

export function extractSupportTicketIdFromChannel(
  channel: string | null | undefined,
): string | null {
  if (!channel) {
    return null;
  }
  const match = channel.match(SUPPORT_TICKET_CHANNEL_RE);
  return match?.[1] ?? null;
}
