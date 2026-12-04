import type { PortalRole } from './developer-portal.constants';

/**
 * Claims carried by a Developer Portal access token.
 * There is intentionally no `id` claim, so the DSP/Admin `JwtStrategy`
 * rejects portal tokens, and the portal guard rejects DSP/Admin tokens
 * (no `aud: dev-portal`, no `token_use: portal_access`).
 */
export interface PortalTokenClaims {
  /** Portal user id. */
  sub: string;
  email: string;
  role: PortalRole;
  /** Session organization; null only for ALTIS_SYSTEM_ADMIN. */
  org_id: string | null;
  product: string;
  aud: string;
  token_use: string;
  iat?: number;
  exp?: number;
}

/** Authenticated portal session, attached to `request.portalSession`. */
export interface PortalSessionContext {
  userId: string;
  email: string;
  role: PortalRole;
  /** Exactly one org for external roles; null for the internal Altis role. */
  orgId: string | null;
  product: string;
  /** True for ALTIS_SYSTEM_ADMIN (internal, cross-org). */
  isInternal: boolean;
}

export interface PortalRequest {
  headers?: Record<string, string | string[] | undefined>;
  portalSession?: PortalSessionContext;
}
