import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Roles } from '@common/constants';

export const ANALYTICS_TOOLS_INVOKE_CAPABILITY = 'analytics.tools.invoke';
export const AI_PRINCIPAL_ISSUER = 'rivergrand-api';
export const AI_PRINCIPAL_AUDIENCE = 'admin';
export const AI_PRINCIPAL_HEADER = 'x-ai-server-principal';

const DEFAULT_TTL_SECONDS = 120;

/**
 * Roles that can never use AI Analytics. Any other non-empty slug is a
 * custom admin-portal role; those only reach the minting code after the
 * interactive `chat` guards (RolesGuard + PermissionsGuard) have already
 * verified the AI_ANALYTICS permission, mirroring the chat route.
 */
const NON_ANALYTICS_ROLES: ReadonlySet<string> = new Set([
  Roles.DSP,
  Roles.CARE_COORDINATOR,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
]);

export interface SignAnalyticsPrincipalInput {
  userId?: string | null;
  orgId?: string | null;
  role?: string | null;
  sessionId?: string | null;
}

export interface AiServerPrincipal {
  userId: string;
  orgId: string;
  role: string;
  sessionId: string;
  capabilities: string[];
}

interface PrincipalClaims {
  sub?: unknown;
  org?: unknown;
  role?: unknown;
  sid?: unknown;
  caps?: unknown;
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function normalizeRole(role?: string | null): string {
  return String(role ?? '')
    .trim()
    .toUpperCase();
}

/**
 * Short-lived signed principal for AI Analytics tool calls.
 *
 * RiverGrandAPI is the only signer. The Python agent forwards the token
 * opaquely via the `X-AI-Server-Principal` header; it never verifies it.
 * Never log the token, the signing key, or claim payloads.
 */
@Injectable()
export class AiAnalyticsPrincipalService {
  constructor(private readonly configService: ConfigService) {}

  private get signingKey(): string {
    return String(
      this.configService.get<string>('aiPrincipal.signingKey') ?? '',
    ).trim();
  }

  private get ttlSeconds(): number {
    const raw = Number(
      this.configService.get<number>('aiPrincipal.ttlSeconds'),
    );
    return Number.isFinite(raw) && raw > 0
      ? Math.floor(raw)
      : DEFAULT_TTL_SECONDS;
  }

  signAnalyticsPrincipal(input: SignAnalyticsPrincipalInput): string | null {
    const signingKey = this.signingKey;
    if (!signingKey) return null;

    const userId = String(input.userId ?? '').trim();
    const orgId = String(input.orgId ?? '').trim();
    const sessionId = String(input.sessionId ?? '').trim();
    const role = normalizeRole(input.role);
    if (!userId || !orgId || !sessionId || !role) return null;
    if (NON_ANALYTICS_ROLES.has(role)) return null;

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    );
    const payload = base64UrlEncode(
      JSON.stringify({
        sub: userId,
        org: orgId,
        role,
        sid: sessionId,
        caps: [ANALYTICS_TOOLS_INVOKE_CAPABILITY],
        iss: AI_PRINCIPAL_ISSUER,
        aud: AI_PRINCIPAL_AUDIENCE,
        iat: now,
        exp: now + this.ttlSeconds,
        jti: randomUUID(),
      }),
    );
    const signature = createHmac('sha256', signingKey)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${signature}`;
  }

  verifyAnalyticsPrincipal(token: string): AiServerPrincipal {
    const signingKey = this.signingKey;
    const raw = String(token ?? '').trim();
    if (!signingKey || !raw) {
      throw new UnauthorizedException('Invalid AI server principal');
    }

    const parts = raw.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Invalid AI server principal');
    }
    const [headerPart, payloadPart, signaturePart] = parts;

    const expected = createHmac('sha256', signingKey)
      .update(`${headerPart}.${payloadPart}`)
      .digest();
    let provided: Buffer;
    try {
      provided = Buffer.from(signaturePart, 'base64url');
    } catch {
      throw new UnauthorizedException('Invalid AI server principal');
    }
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      throw new UnauthorizedException('Invalid AI server principal');
    }

    let header: { alg?: unknown };
    let claims: PrincipalClaims;
    try {
      header = JSON.parse(
        Buffer.from(headerPart, 'base64url').toString('utf8'),
      ) as { alg?: unknown };
      claims = JSON.parse(
        Buffer.from(payloadPart, 'base64url').toString('utf8'),
      ) as PrincipalClaims;
    } catch {
      throw new UnauthorizedException('Invalid AI server principal');
    }

    const now = Math.floor(Date.now() / 1000);
    if (
      header.alg !== 'HS256' ||
      claims.iss !== AI_PRINCIPAL_ISSUER ||
      claims.aud !== AI_PRINCIPAL_AUDIENCE ||
      typeof claims.exp !== 'number' ||
      claims.exp <= now ||
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      typeof claims.org !== 'string' ||
      !claims.org ||
      typeof claims.role !== 'string' ||
      !claims.role ||
      typeof claims.sid !== 'string' ||
      !claims.sid ||
      !Array.isArray(claims.caps) ||
      !claims.caps.every((cap) => typeof cap === 'string')
    ) {
      throw new UnauthorizedException('Invalid AI server principal');
    }

    return {
      userId: claims.sub,
      orgId: claims.org,
      role: claims.role,
      sessionId: claims.sid,
      capabilities: claims.caps,
    };
  }
}
