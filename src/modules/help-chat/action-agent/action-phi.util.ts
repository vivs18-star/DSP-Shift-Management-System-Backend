/**
 * PHI minimisation for Action Agent answers (issue #509).
 *
 * Action Agent answers are stored in help_chat_messages and later replayed to
 * the external LLM agent as message history, so everything an answer contains
 * must already be safe to hand to an LLM:
 *  - clients are shown by initials only (no full names, addresses, DOB, phone);
 *  - shift notes are never selected or returned (v1);
 *  - any free text (ticket subjects, alert titles, care plan labels) goes
 *    through redactPhi() which masks emails, phone numbers, SSNs and dates.
 */

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g;
const PHONE_PATTERN =
  /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const DATE_PATTERN = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g;

export function redactPhi(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value
    .replace(EMAIL_PATTERN, '[email]')
    .replace(SSN_PATTERN, '[ssn]')
    .replace(PHONE_PATTERN, '[phone]')
    .replace(DATE_PATTERN, '[date]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncateText(value: string, maxLength = 80): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

/** Client display label: initials only, e.g. "J.D.". */
export function clientInitials(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string {
  const parts = [firstName, lastName]
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0)
    .map((part) => `${part.charAt(0).toUpperCase()}.`);
  return parts.length > 0 ? parts.join('') : 'Client';
}

/** Staff display name (DSPs/admins are users of the app, not PHI subjects). */
export function staffName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string {
  const name = [firstName, lastName]
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0)
    .join(' ');
  return name || 'Unknown';
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "2026-03-04 09:30 UTC" */
export function formatDateTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (!date) {
    return 'not set';
  }
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** "2026-03-04" */
export function formatDate(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (!date) {
    return 'not set';
  }
  return date.toISOString().slice(0, 10);
}

export function humanizeStatus(value: string | null | undefined): string {
  if (!value) {
    return 'Unknown';
  }
  const text = value.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}
