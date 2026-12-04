import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AiAnalyticsPrincipalService } from '../ai-analytics-principal.service';
import {
  AiAnalyticsToolsGuard,
  assertAnalyticsToolsCapability,
} from './ai-analytics-tools.guard';

const SERVICE_KEY = 'service-key';
const SIGNING_KEY = 'guard-test-signing-key-0123456789abcdef';

function makeContext(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => null,
    getClass: () => null,
  } as unknown as ExecutionContext;
}

function makeGuard(): {
  guard: AiAnalyticsToolsGuard;
  principalService: AiAnalyticsPrincipalService;
} {
  const configValues: Record<string, unknown> = {
    'shiftSummary.apiKey': SERVICE_KEY,
    'aiPrincipal.signingKey': SIGNING_KEY,
    'aiPrincipal.ttlSeconds': 120,
  };
  const config = {
    get: (key: string) => configValues[key],
  } as unknown as ConfigService;
  const principalService = new AiAnalyticsPrincipalService(config);
  const guard = new AiAnalyticsToolsGuard(
    config,
    { canActivate: jest.fn(() => Promise.resolve(true)) } as never,
    { getAllAndOverride: jest.fn(() => undefined) } as never,
    { findOne: jest.fn() } as never,
    { findOne: jest.fn() } as never,
    principalService,
  );
  return { guard, principalService };
}

function validToken(principalService: AiAnalyticsPrincipalService): string {
  return principalService.signAnalyticsPrincipal({
    userId: 'user-1',
    orgId: 'org-1',
    role: 'ADMIN',
    sessionId: 'conv-1',
  }) as string;
}

describe('AiAnalyticsToolsGuard service mode', () => {
  it('rejects the old style: API key + trusted X-Org-Id only', async () => {
    const { guard } = makeGuard();
    const request = {
      headers: { 'x-api-key': SERVICE_KEY, 'x-org-id': 'org-1' },
    };
    await expect(guard.canActivate(makeContext(request))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a valid API key with a missing principal', async () => {
    const { guard } = makeGuard();
    const request = { headers: { 'x-api-key': SERVICE_KEY } };
    await expect(guard.canActivate(makeContext(request))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a valid API key with a forged principal', async () => {
    const { guard } = makeGuard();
    const request = {
      headers: {
        'x-api-key': SERVICE_KEY,
        'x-ai-server-principal': 'aaa.bbb.ccc',
      },
    };
    await expect(guard.canActivate(makeContext(request))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a principal whose org disagrees with X-Org-Id (403)', async () => {
    const { guard, principalService } = makeGuard();
    const request: Record<string, unknown> = {
      headers: {
        'x-api-key': SERVICE_KEY,
        'x-org-id': 'org-attacker',
        'x-ai-server-principal': validToken(principalService),
      },
    };
    await expect(guard.canActivate(makeContext(request))).rejects.toThrow(
      ForbiddenException,
    );
    expect(request.serviceOrgId).toBeUndefined();
  });

  it('scopes the request to the principal org', async () => {
    const { guard, principalService } = makeGuard();
    const request: Record<string, unknown> = {
      headers: {
        'x-api-key': SERVICE_KEY,
        'x-ai-server-principal': validToken(principalService),
      },
    };
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request.serviceOrgId).toBe('org-1');
    expect(request.aiAnalyticsAuthMode).toBe('service');
    expect((request.aiPrincipal as { orgId: string }).orgId).toBe('org-1');
  });

  it('accepts a matching X-Org-Id header alongside the principal', async () => {
    const { guard, principalService } = makeGuard();
    const request: Record<string, unknown> = {
      headers: {
        'x-api-key': SERVICE_KEY,
        'x-org-id': 'org-1',
        'x-ai-server-principal': validToken(principalService),
      },
    };
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request.serviceOrgId).toBe('org-1');
  });

  it('does not fall back to service mode when the API key is wrong', async () => {
    const { guard, principalService } = makeGuard();
    const request: Record<string, unknown> = {
      headers: {
        'x-api-key': 'wrong-key',
        'x-ai-server-principal': validToken(principalService),
      },
      user: { id: 'user-1', role: 'ADMIN' },
    };
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request.aiAnalyticsAuthMode).toBe('jwt');
    expect(request.serviceOrgId).toBeUndefined();
  });
});

describe('assertAnalyticsToolsCapability', () => {
  it('rejects a service principal without the invoke capability (403)', () => {
    expect(() =>
      assertAnalyticsToolsCapability({
        aiAnalyticsAuthMode: 'service',
        aiPrincipal: {
          userId: 'user-1',
          orgId: 'org-1',
          role: 'ADMIN',
          sessionId: 'conv-1',
          capabilities: [],
        },
      }),
    ).toThrow(ForbiddenException);
  });

  it('allows a service principal with the invoke capability', () => {
    expect(() =>
      assertAnalyticsToolsCapability({
        aiAnalyticsAuthMode: 'service',
        aiPrincipal: {
          userId: 'user-1',
          orgId: 'org-1',
          role: 'ADMIN',
          sessionId: 'conv-1',
          capabilities: ['analytics.tools.invoke'],
        },
      }),
    ).not.toThrow();
  });
});
