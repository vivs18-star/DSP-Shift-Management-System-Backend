import { INVITE_TOKEN_EXPIRY_HOURS } from '@common/constants';
import {
  REINVITE_COOLDOWN_MS,
  reinviteCooldownRemainingMs,
} from './reinvite-cooldown';

const HOUR_MS = 60 * 60 * 1000;

describe('reinviteCooldownRemainingMs', () => {
  const now = new Date('2026-10-08T08:00:00.000Z').getTime();

  it('blocks a resend during the first 5 minutes', () => {
    const expiry = new Date(
      now - 2 * 60 * 1000 + INVITE_TOKEN_EXPIRY_HOURS * HOUR_MS,
    ).toISOString();
    const remaining = reinviteCooldownRemainingMs(expiry, now);
    expect(remaining).toBe(3 * 60 * 1000);
    expect(remaining).toBeLessThanOrEqual(REINVITE_COOLDOWN_MS);
  });

  it('allows a resend once 5 minutes have passed, even if the invite link is still valid', () => {
    const expiry = new Date(
      now - 6 * 60 * 1000 + INVITE_TOKEN_EXPIRY_HOURS * HOUR_MS,
    ).toISOString();
    expect(reinviteCooldownRemainingMs(expiry, now)).toBe(0);
  });

  it('allows a resend when the stored expiry cannot be read', () => {
    expect(reinviteCooldownRemainingMs('not-a-date', now)).toBe(0);
  });
});
