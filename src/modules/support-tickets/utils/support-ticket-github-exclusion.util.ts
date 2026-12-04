import {
  SUPPORT_TICKET_SOURCES_EXCLUDED_FROM_GITHUB,
  SupportTicketSource,
} from '../constants/support-ticket.constants';

/**
 * Tickets whose source carries personal details (e.g. account deletion
 * requests) must never be copied to the engineering issue tracker.
 */
export function isSupportTicketExcludedFromGitHub(ticket: {
  source?: SupportTicketSource | string | null;
}): boolean {
  if (!ticket.source) {
    return false;
  }
  return SUPPORT_TICKET_SOURCES_EXCLUDED_FROM_GITHUB.has(
    ticket.source as SupportTicketSource,
  );
}
