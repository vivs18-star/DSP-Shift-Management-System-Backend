import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DeveloperPortalService } from './developer-portal.service';
import { PortalTokenService } from './portal-token.service';
import {
  PortalAuditAction,
  PortalPermission,
  PortalRole,
  PortalUserStatus,
  portalRoleHasPermission,
} from './developer-portal.constants';
import type { PortalSessionContext } from './developer-portal.types';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const PASSWORD = 'Str0ng!Password';

const session = (
  role: PortalRole,
  orgId: string | null,
  userId = 'actor-1',
): PortalSessionContext => ({
  userId,
  email: `${userId}@example.com`,
  role,
  orgId: role === PortalRole.ALTIS_SYSTEM_ADMIN ? null : orgId,
  product: 'dev-portal',
  isInternal: role === PortalRole.ALTIS_SYSTEM_ADMIN,
});

describe('DeveloperPortalService', () => {
  let service: DeveloperPortalService;
  let tokenService: PortalTokenService;
  let portalUsers: {
    findOne: jest.Mock;
    find: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  let organizations: { findOne: jest.Mock };
  let audit: { record: jest.Mock };
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
  });

  beforeEach(() => {
    process.env.PORTAL_JWT_SECRET = 'portal-test-secret';
    portalUsers = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
      create: jest.fn((value: unknown) => value),
      update: jest.fn().mockResolvedValue(undefined),
    };
    organizations = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          [ORG_A, ORG_B].includes(where.id)
            ? { id: where.id, name: `Org ${where.id.slice(0, 4)}` }
            : null,
        ),
      ),
    };
    audit = { record: jest.fn().mockResolvedValue({ id: 'audit-1' }) };
    tokenService = new PortalTokenService(new JwtService({}), {
      get: jest.fn(),
    } as unknown as ConfigService);
    service = new DeveloperPortalService(
      portalUsers as never,
      organizations as never,
      tokenService,
      audit as never,
    );
  });

  afterEach(() => {
    delete process.env.PORTAL_JWT_SECRET;
  });

  describe('register', () => {
    it('creates the account as a pending DEVELOPER in the given org', async () => {
      portalUsers.findOne.mockResolvedValue(null);

      const result = await service.register({
        email: ' New@Example.com ',
        password: PASSWORD,
        orgId: ORG_A,
      });

      expect(result.data).toEqual({
        status: PortalUserStatus.PENDING_APPROVAL,
      });
      expect(portalUsers.save).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'new@example.com',
          role: PortalRole.DEVELOPER,
          status: PortalUserStatus.PENDING_APPROVAL,
          orgId: ORG_A,
        }),
      );
    });

    it('rejects unknown organizations', async () => {
      await expect(
        service.register({
          email: 'x@example.com',
          password: PASSWORD,
          orgId: '33333333-3333-4333-8333-333333333333',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('login', () => {
    const account = (overrides: Record<string, unknown> = {}) => ({
      id: 'dev-1',
      email: 'dev@example.com',
      passwordHash,
      role: PortalRole.DEVELOPER,
      status: PortalUserStatus.ENABLED,
      orgId: ORG_A,
      ...overrides,
    });

    it('issues a session with exactly one org resolved from the account', async () => {
      portalUsers.findOne.mockResolvedValue(account());

      const result = await service.login({
        email: 'dev@example.com',
        password: PASSWORD,
      });

      expect(result.data.session).toEqual(
        expect.objectContaining({
          userId: 'dev-1',
          role: PortalRole.DEVELOPER,
          orgId: ORG_A,
          product: 'dev-portal',
          isInternal: false,
        }),
      );
      const verified = tokenService.verify(result.data.accessToken);
      expect(verified.orgId).toBe(ORG_A);
      expect(verified.role).toBe(PortalRole.DEVELOPER);
    });

    it('rejects disabled accounts', async () => {
      portalUsers.findOne.mockResolvedValue(
        account({ status: PortalUserStatus.DISABLED }),
      );
      await expect(
        service.login({ email: 'dev@example.com', password: PASSWORD }),
      ).rejects.toThrow('Your account is disabled');
    });

    it('rejects accounts still pending approval', async () => {
      portalUsers.findOne.mockResolvedValue(
        account({ status: PortalUserStatus.PENDING_APPROVAL }),
      );
      await expect(
        service.login({ email: 'dev@example.com', password: PASSWORD }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a wrong password and unknown emails the same way', async () => {
      portalUsers.findOne.mockResolvedValueOnce(account());
      await expect(
        service.login({ email: 'dev@example.com', password: 'Wrong!Pass1' }),
      ).rejects.toThrow('Invalid email or password');

      portalUsers.findOne.mockResolvedValueOnce(null);
      await expect(
        service.login({ email: 'nobody@example.com', password: PASSWORD }),
      ).rejects.toThrow('Invalid email or password');
    });

    it('refuses external accounts without an organization', async () => {
      portalUsers.findOne.mockResolvedValue(account({ orgId: null }));
      await expect(
        service.login({ email: 'dev@example.com', password: PASSWORD }),
      ).rejects.toThrow('not linked to an organization');
    });

    it('gives the Altis system admin an internal session with no org', async () => {
      portalUsers.findOne.mockResolvedValue(
        account({ role: PortalRole.ALTIS_SYSTEM_ADMIN, orgId: null }),
      );
      const result = await service.login({
        email: 'dev@example.com',
        password: PASSWORD,
      });
      expect(result.data.session.orgId).toBeNull();
      expect(result.data.session.isInternal).toBe(true);
    });
  });

  describe('tenant developer admin boundaries', () => {
    const tenantAdmin = session(PortalRole.TENANT_DEVELOPER_ADMIN, ORG_A);

    it('lacks production approval, scope grants, raw secrets and cross-org access', () => {
      for (const permission of [
        PortalPermission.PRODUCTION_APPROVE,
        PortalPermission.SCOPES_GRANT,
        PortalPermission.SECRETS_VIEW_RAW,
        PortalPermission.ORGS_CROSS_ACCESS,
        PortalPermission.ROUTES_ASSIGN,
        PortalPermission.USERS_APPROVE,
        PortalPermission.ROLES_ASSIGN,
      ]) {
        expect(
          portalRoleHasPermission(
            PortalRole.TENANT_DEVELOPER_ADMIN,
            permission,
          ),
        ).toBe(false);
        expect(
          portalRoleHasPermission(PortalRole.ALTIS_SYSTEM_ADMIN, permission),
        ).toBe(true);
      }
    });

    it('cannot change their own role', async () => {
      await expect(
        service.changeTeamMemberRole(
          tenantAdmin,
          tenantAdmin.userId,
          PortalRole.TENANT_DEVELOPER_ADMIN,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('cannot grant the internal Altis role', async () => {
      await expect(
        service.changeTeamMemberRole(
          tenantAdmin,
          'dev-2',
          PortalRole.ALTIS_SYSTEM_ADMIN,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(portalUsers.update).not.toHaveBeenCalled();
    });

    it('cannot reach users in other orgs', async () => {
      portalUsers.findOne.mockResolvedValue(null);
      await expect(
        service.changeTeamMemberRole(
          tenantAdmin,
          'other-org-user',
          PortalRole.DEVELOPER,
        ),
      ).rejects.toThrow(NotFoundException);
      expect(portalUsers.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'other-org-user', orgId: ORG_A },
        }),
      );
    });

    it('can promote a teammate in their own org (audited)', async () => {
      portalUsers.findOne.mockResolvedValue({
        id: 'dev-2',
        role: PortalRole.DEVELOPER,
        orgId: ORG_A,
      });
      await service.changeTeamMemberRole(
        tenantAdmin,
        'dev-2',
        PortalRole.TENANT_DEVELOPER_ADMIN,
      );
      expect(portalUsers.update).toHaveBeenCalledWith('dev-2', {
        role: PortalRole.TENANT_DEVELOPER_ADMIN,
      });
      expect(audit.record).toHaveBeenCalledWith(
        tenantAdmin,
        expect.objectContaining({
          action: PortalAuditAction.TEAM_ROLE_CHANGED,
          targetOrgId: ORG_A,
        }),
      );
    });

    it('lists only the session org team', async () => {
      await service.listTeam(tenantAdmin);
      expect(portalUsers.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { orgId: ORG_A } }),
      );
    });

    it('cannot call Altis admin actions', async () => {
      await expect(
        service.adminSetUserStatus(
          tenantAdmin,
          'dev-2',
          PortalUserStatus.ENABLED,
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.adminSetUserRole(tenantAdmin, 'dev-2', PortalRole.DEVELOPER),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Altis system admin', () => {
    const altis = session(PortalRole.ALTIS_SYSTEM_ADMIN, null, 'altis-1');

    it('approves users in any org and records a cross-org audit entry', async () => {
      portalUsers.findOne.mockResolvedValue({
        id: 'dev-9',
        role: PortalRole.DEVELOPER,
        status: PortalUserStatus.PENDING_APPROVAL,
        orgId: ORG_B,
      });

      const result = await service.adminSetUserStatus(
        altis,
        'dev-9',
        PortalUserStatus.ENABLED,
      );

      expect(result.data.status).toBe(PortalUserStatus.ENABLED);
      expect(portalUsers.update).toHaveBeenCalledWith(
        'dev-9',
        expect.objectContaining({
          status: PortalUserStatus.ENABLED,
          statusChangedBy: 'altis-1',
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(altis, {
        action: PortalAuditAction.USER_STATUS_CHANGED,
        targetOrgId: ORG_B,
        targetPortalUserId: 'dev-9',
        details: {
          previousStatus: PortalUserStatus.PENDING_APPROVAL,
          status: PortalUserStatus.ENABLED,
        },
      });
    });

    it('can disable users', async () => {
      portalUsers.findOne.mockResolvedValue({
        id: 'dev-9',
        role: PortalRole.DEVELOPER,
        status: PortalUserStatus.ENABLED,
        orgId: ORG_B,
      });
      const result = await service.adminSetUserStatus(
        altis,
        'dev-9',
        PortalUserStatus.DISABLED,
      );
      expect(result.data.status).toBe(PortalUserStatus.DISABLED);
    });

    it('cannot set PENDING_APPROVAL through the status endpoint', async () => {
      await expect(
        service.adminSetUserStatus(
          altis,
          'dev-9',
          PortalUserStatus.PENDING_APPROVAL,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('lists users across orgs (audited)', async () => {
      await service.adminListUsers(altis, { orgId: ORG_B });
      expect(portalUsers.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { orgId: ORG_B } }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        altis,
        expect.objectContaining({
          action: PortalAuditAction.USERS_LISTED,
          targetOrgId: ORG_B,
        }),
      );
    });
  });
});
