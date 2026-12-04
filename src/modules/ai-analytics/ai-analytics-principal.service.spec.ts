import { createHmac } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  AiAnalyticsPrincipalService,
  ANALYTICS_TOOLS_INVOKE_CAPABILITY,
} from './ai-analytics-principal.service';

const SIGNING_KEY = 'test-signing-key-at-least-32-chars-long!!';

function makeService(
  values: Record<string, unknown>,
): AiAnalyticsPrincipalService {
  const config = {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
  return new AiAnalyticsPrincipalService(config);
}

function makeConfiguredService(
  overrides: Record<string, unknown> = {},
): AiAnalyticsPrincipalService {
  return makeService({
    'aiPrincipal.signingKey': SIGNING_KEY,
    'aiPrincipal.ttlSeconds': 120,
    ...overrides,
  });
}

const INPUT = {
  userId: 'user-1',
  orgId: 'org-1',
  role: 'ADMIN',
  sessionId: 'conv-1',
};

describe('AiAnalyticsPrincipalService', () => {
  it('signs and verifies a round-trip principal with scoped claims', () => {
    const service = makeConfiguredService();
    const token = service.signAnalyticsPrincipal(INPUT);
    expect(token).toBeTruthy();

    const principal = service.verifyAnalyticsPrincipal(token as string);
    expect(principal.userId).toBe('user-1');
    expect(principal.orgId).toBe('org-1');
    expect(principal.role).toBe('ADMIN');
    expect(principal.sessionId).toBe('conv-1');
    expect(principal.capabilities).toContain(ANALYTICS_TOOLS_INVOKE_CAPABILITY);
  });

  it('normalizes the role claim', () => {
    const service = makeConfiguredService();
    const token = service.signAnalyticsPrincipal({ ...INPUT, role: ' admin ' });
    expect(service.verifyAnalyticsPrincipal(token as string).role).toBe(
      'ADMIN',
    );
  });

  it('mints nothing when the signing key is unset', () => {
    const service = makeService({ 'aiPrincipal.ttlSeconds': 120 });
    expect(service.signAnalyticsPrincipal(INPUT)).toBeNull();
  });

  it('mints nothing for roles that cannot use AI Analytics', () => {
    const service = makeConfiguredService();
    expect(
      service.signAnalyticsPrincipal({ ...INPUT, role: 'DSP' }),
    ).toBeNull();
    expect(service.signAnalyticsPrincipal({ ...INPUT, role: '' })).toBeNull();
    expect(
      service.signAnalyticsPrincipal({ ...INPUT, role: undefined }),
    ).toBeNull();
  });

  it('rejects an expired token', () => {
    const service = makeConfiguredService();
    const token = service.signAnalyticsPrincipal(INPUT) as string;
    jest.useFakeTimers();
    try {
      jest.setSystemTime(Date.now() + 121_000);
      expect(() => service.verifyAnalyticsPrincipal(token)).toThrow(
        UnauthorizedException,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects a forged payload', () => {
    const service = makeConfiguredService();
    const token = service.signAnalyticsPrincipal(INPUT) as string;
    const [header, , signature] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        sub: 'user-1',
        org: 'org-2',
        role: 'ADMIN',
        sid: 'conv-1',
        caps: [ANALYTICS_TOOLS_INVOKE_CAPABILITY],
        iss: 'rivergrand-api',
        aud: 'admin',
        exp: Math.floor(Date.now() / 1000) + 120,
        jti: 'forged',
      }),
    ).toString('base64url');
    expect(() =>
      service.verifyAnalyticsPrincipal(
        `${header}.${forgedPayload}.${signature}`,
      ),
    ).toThrow(UnauthorizedException);
  });

  it('rejects a token signed with a different key', () => {
    const signer = makeConfiguredService();
    const verifier = makeConfiguredService({
      'aiPrincipal.signingKey': 'another-signing-key-that-is-different-1',
    });
    const token = signer.signAnalyticsPrincipal(INPUT) as string;
    expect(() => verifier.verifyAnalyticsPrincipal(token)).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a token for the wrong audience', () => {
    const service = makeConfiguredService();
    const header = Buffer.from(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    ).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'user-1',
        org: 'org-1',
        role: 'ADMIN',
        sid: 'conv-1',
        caps: [ANALYTICS_TOOLS_INVOKE_CAPABILITY],
        iss: 'rivergrand-api',
        aud: 'other-audience',
        exp: Math.floor(Date.now() / 1000) + 120,
        jti: 'crafted',
      }),
    ).toString('base64url');
    const signature = createHmac('sha256', SIGNING_KEY)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(() =>
      service.verifyAnalyticsPrincipal(`${header}.${payload}.${signature}`),
    ).toThrow(UnauthorizedException);
  });

  it('rejects malformed tokens', () => {
    const service = makeConfiguredService();
    expect(() => service.verifyAnalyticsPrincipal('')).toThrow(
      UnauthorizedException,
    );
    expect(() => service.verifyAnalyticsPrincipal('not-a-jwt')).toThrow(
      UnauthorizedException,
    );
  });
});
