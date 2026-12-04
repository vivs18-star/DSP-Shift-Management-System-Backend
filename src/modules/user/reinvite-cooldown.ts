import { INVITE_TOKEN_EXPIRY_HOURS } from '@common/constants';

/** Minimum time between invite emails for the same user. */
export const REINVITE_COOLDOWN_MS = 5 * 60 * 1000;

export const REINVITE_COOLDOWN_CODE = 'REINVITE_COOLDOWN';

/**
 * Milliseconds left in the 5-minute resend window.
 * Invite tokens store an expiry INVITE_TOKEN_EXPIRY_HOURS after they were
 * issued, so the send time is that expiry minus the invite lifetime.
 */
export function reinviteCooldownRemainingMs(
  tokenExpiryDate: string,
  now = Date.now(),
  issuedAtIso?: string,
): number {
  const issuedFromField = issuedAtIso ? new Date(issuedAtIso).getTime() : NaN;
  const expiry = new Date(tokenExpiryDate).getTime();
  const issuedAt = Number.isNaN(issuedFromField)
    ? expiry - INVITE_TOKEN_EXPIRY_HOURS * 60 * 60 * 1000
    : issuedFromField;
  if (Number.isNaN(issuedAt) || issuedAt > now) return 0;

  const remaining = issuedAt + REINVITE_COOLDOWN_MS - now;
  return remaining > 0 ? remaining : 0;
}
