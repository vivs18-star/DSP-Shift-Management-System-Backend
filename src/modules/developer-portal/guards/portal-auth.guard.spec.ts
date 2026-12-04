import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { PortalAuthGuard } from './portal-auth.guard';
import { PortalTokenService } from '../portal-token.service';
import {
  PortalPermission,
  PortalRole,
  PortalUserStatus,
} from '../developer-portal.constants';
import type { PortalRequest } from '../developer-portal.types';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

describe('PortalAuthGuard', () => {
  let tokenService: PortalTokenService;
  let portalUsers: { findOne: jest.Mock };
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: PortalAuthGuard;

  const contextFor = (request: PortalRequest): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => undefined,
      getClass: () => undefined,
    }) as unknown as ExecutionContext;

  const bearer = (token: string): PortalRequest => ({
    headers: { authorization: `Bearer ${token}` },
  });

  const tokenFor = (role: PortalRole, orgId: string | null) =>
    tokenService.sign({
      userId: 'user-1',
      email: 'user@example.com',
      role,
      orgId,
    }).accessToken;

  beforeEach(() => {
    process.env.PORTAL_JWT_SECRET = 'portal-test-secret';
    tokenService = new PortalTokenService(new JwtService({}), {
      get: jest.fn(),
    } as unknown as ConfigService);
    portalUsers = { findOne: jest.fn() };
    reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) };
    guard = new PortalAuthGuard(
      reflector as unknown as Reflector,
      portalUsers as never,
      tokenService,
    );
  });

  afterEach(() => {
    delete process.env.PORTAL_JWT_SECRET;
  });

  it('attaches a single-org session for an enabled developer', async () => {
    portalUsers.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: PortalRole.DEVELOPER,
      status: PortalUserStatus.ENABLED,
      orgId: ORG_A,
    });
    const request = bearer(tokenFor(PortalRole.DEVELOPER, ORG_A));

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.portalSession).toEqual(
      expect.objectContaining({
        userId: 'user-1',
        role: PortalRole.DEVELOPER,
        orgId: ORG_A,
        isInternal: false,
      }),
    );
  });

  it('rejects requests without a token', async () => {
    await expect(
      guard.canActivate(contextFor({ headers: {} })),
    ).rejects.toThrow('Portal session required');
  });

  it('rejects disabled users even with a still-valid token', async () => {
    portalUsers.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: PortalRole.DEVELOPER,
      status: PortalUserStatus.DISABLED,
      orgId: ORG_A,
    });
    await expect(
      guard.canActivate(
        contextFor(bearer(tokenFor(PortalRole.DEVELOPER, ORG_A))),
      ),
    ).rejects.toThrow('Portal account is not enabled');
  });

  it('rejects a token whose org no longer matches the account', async () => {
    portalUsers.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: PortalRole.DEVELOPER,
      status: PortalUserStatus.ENABLED,
      orgId: ORG_B,
    });
    await expect(
      guard.canActivate(
        contextFor(bearer(tokenFor(PortalRole.DEVELOPER, ORG_A))),
      ),
    ).rejects.toThrow('Portal organization changed');
  });

  it('rejects external tokens without an org claim', async () => {
    await expect(
      guard.canActivate(
        contextFor(bearer(tokenFor(PortalRole.DEVELOPER, null))),
      ),
    ).rejects.toThrow('Portal session has no organization');
  });

  it('rejects DSP/Admin product tokens', async () => {
    const productToken = new JwtService({}).sign(
      { id: 'user-1', role: 'ADMIN', org_id: ORG_A },
      { secret: 'portal-test-secret' },
    );
    await expect(
      guard.canActivate(contextFor(bearer(productToken))),
    ).rejects.toThrow('Invalid or expired portal session');
  });

  it('forbids a tenant developer admin from Altis-only permissions', async () => {
    portalUsers.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: PortalRole.TENANT_DEVELOPER_ADMIN,
      status: PortalUserStatus.ENABLED,
      orgId: ORG_A,
    });
    reflector.getAllAndOverride.mockReturnValue([
      PortalPermission.PRODUCTION_APPROVE,
    ]);
    await expect(
      guard.canActivate(
        contextFor(bearer(tokenFor(PortalRole.TENANT_DEVELOPER_ADMIN, ORG_A))),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lets the Altis system admin through with an internal, org-less session', async () => {
    portalUsers.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: PortalRole.ALTIS_SYSTEM_ADMIN,
      status: PortalUserStatus.ENABLED,
      orgId: null,
    });
    reflector.getAllAndOverride.mockReturnValue([
      PortalPermission.USERS_APPROVE,
      PortalPermission.PRODUCTION_APPROVE,
    ]);
    const request = bearer(tokenFor(PortalRole.ALTIS_SYSTEM_ADMIN, null));
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.portalSession).toEqual(
      expect.objectContaining({ orgId: null, isInternal: true }),
    );
  });
});
