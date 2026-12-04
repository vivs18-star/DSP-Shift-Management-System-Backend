import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RbacModule, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { DashboardService } from './dashboard.service';
import {
  ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
  ADMIN_DASHBOARD_DEFAULT_WIDGETS,
  AdminDashboardWidgetKey,
} from './constants/admin-dashboard-widgets';
import {
  AdminDashboardLayout,
  AdminDashboardLayoutScope,
} from './entities/admin-dashboard-layout.entity';

const ORG_ID = 'org-1';
const SUPERADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_USER_ID = '22222222-2222-4222-8222-222222222222';

const superadmin: AuthTokenPayload = {
  id: SUPERADMIN_ID,
  role: Roles.SUPERADMIN,
  org_id: ORG_ID,
};

const admin: AuthTokenPayload = {
  id: '33333333-3333-4333-8333-333333333333',
  role: Roles.ADMIN,
  org_id: ORG_ID,
};

type LayoutWhere = {
  orgId: string;
  scope: AdminDashboardLayoutScope;
  scopeKey: string;
};

function layout(
  scope: AdminDashboardLayoutScope,
  scopeKey: string,
  keys: AdminDashboardWidgetKey[],
): AdminDashboardLayout {
  return {
    id: `${scope}-${scopeKey}`,
    orgId: ORG_ID,
    scope,
    scopeKey,
    widgets: keys.map((key, order) => ({ key, order })),
    disabledQuickActionPaths: null,
    updatedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

type TargetUser = {
  id: string;
  firstName: string;
  lastName: string;
  role: { slug: string; name: string };
};

type ManagedLayoutData = {
  source: string;
  widgets: { key: string }[];
  userId?: string;
};

function dataOf<T>(response: { data: unknown }): T {
  return response.data as T;
}

function makeService(options: {
  layouts?: AdminDashboardLayout[];
  targetUser?: TargetUser | null;
}) {
  const layouts = [...(options.layouts ?? [])];

  const layoutRepository = {
    findOne: jest.fn(({ where }: { where: LayoutWhere }) =>
      Promise.resolve(
        layouts.find(
          (item) =>
            item.orgId === where.orgId &&
            item.scope === where.scope &&
            item.scopeKey === where.scopeKey,
        ) ?? null,
      ),
    ),
    find: jest.fn(() => Promise.resolve(layouts)),
    save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    delete: jest.fn(() => Promise.resolve({ affected: 1 })),
  };

  const queryBuilder = {
    innerJoinAndSelect: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn(() => Promise.resolve(options.targetUser ?? null)),
    getMany: jest.fn(() =>
      Promise.resolve(options.targetUser ? [options.targetUser] : []),
    ),
  };

  const userRepository = {
    createQueryBuilder: jest.fn(() => queryBuilder),
    findOne: jest.fn(() => Promise.resolve(null)),
  };

  const roleRepository = {
    findOne: jest.fn(({ where }: { where: { slug: string } }) =>
      Promise.resolve({ id: `role-${where.slug}`, slug: where.slug }),
    ),
    find: jest.fn(() =>
      Promise.resolve([
        { id: 'r1', name: 'Admin', slug: Roles.ADMIN, isSystem: true },
        { id: 'r2', name: 'DSP', slug: Roles.DSP, isSystem: true },
      ]),
    ),
  };

  const permissionRepository = {
    find: jest.fn(() =>
      Promise.resolve([
        { module: RbacModule.DASHBOARD, canView: true },
        { module: RbacModule.ANNOUNCEMENTS, canView: true },
        { module: RbacModule.ACTION_CENTER, canView: true },
        { module: RbacModule.REPORTS, canView: true },
        { module: RbacModule.BILLING, canView: false },
      ]),
    ),
  };

  const service = new DashboardService(
    userRepository as never,
    {} as never,
    {} as never,
    {} as never,
    roleRepository as never,
    permissionRepository as never,
    layoutRepository as never,
  );

  return { service, layoutRepository };
}

const adminTarget = {
  id: TARGET_USER_ID,
  firstName: 'Ada',
  lastName: 'Admin',
  role: { slug: Roles.ADMIN, name: 'Admin' },
};

describe('DashboardService - manage current dashboards (superadmin)', () => {
  describe('superadmin gating', () => {
    it('rejects non-superadmins from listing roles and users', async () => {
      const { service } = makeService({});
      await expect(service.listManageRoles(admin)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(service.listManageUsers(admin)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('rejects non-superadmins from viewing or saving other layouts', async () => {
      const { service } = makeService({ targetUser: adminTarget });
      await expect(
        service.getManagedLayout(admin, {
          scope: AdminDashboardLayoutScope.USER_OVERRIDE,
          scopeKey: TARGET_USER_ID,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.saveManagedRoleLayout(admin, {
          roleSlug: Roles.ADMIN,
          widgets: [],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.saveManagedUserLayout(admin, {
          userId: TARGET_USER_ID,
          widgets: [],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.resetManagedUserLayout(admin, TARGET_USER_ID),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lists only admin-portal roles for the superadmin', async () => {
      const { service } = makeService({
        layouts: [
          layout(AdminDashboardLayoutScope.ORG_ROLE_DEFAULT, Roles.ADMIN, [
            AdminDashboardWidgetKey.STATS_OVERVIEW,
          ]),
        ],
      });
      const result = await service.listManageRoles(superadmin);
      expect(dataOf<{ roles: unknown[] }>(result).roles).toEqual([
        {
          id: 'r1',
          name: 'Admin',
          slug: Roles.ADMIN,
          isSystem: true,
          hasRoleDefault: true,
        },
      ]);
    });
  });

  describe('layout resolution for a user', () => {
    it('uses the user override first', async () => {
      const { service } = makeService({
        targetUser: adminTarget,
        layouts: [
          layout(AdminDashboardLayoutScope.USER_OVERRIDE, TARGET_USER_ID, [
            AdminDashboardWidgetKey.ANNOUNCEMENTS,
          ]),
          layout(AdminDashboardLayoutScope.ORG_ROLE_DEFAULT, Roles.ADMIN, [
            AdminDashboardWidgetKey.STATS_OVERVIEW,
          ]),
        ],
      });
      const result = await service.getManagedLayout(superadmin, {
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: TARGET_USER_ID,
      });
      const data = dataOf<ManagedLayoutData>(result);
      expect(data.source).toBe('USER_OVERRIDE');
      expect(data.widgets.map((w) => w.key)).toEqual([
        AdminDashboardWidgetKey.ANNOUNCEMENTS,
      ]);
    });

    it('falls back to the role default, then org default, then system default', async () => {
      const roleCase = makeService({
        targetUser: adminTarget,
        layouts: [
          layout(AdminDashboardLayoutScope.ORG_ROLE_DEFAULT, Roles.ADMIN, [
            AdminDashboardWidgetKey.MY_ACTIONS,
          ]),
          layout(
            AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
            ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
            [AdminDashboardWidgetKey.QUICK_ACTIONS],
          ),
        ],
      });
      const roleResult = await roleCase.service.getManagedLayout(superadmin, {
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: TARGET_USER_ID,
      });
      expect(dataOf<ManagedLayoutData>(roleResult).source).toBe(
        'ORG_ROLE_DEFAULT',
      );

      const orgCase = makeService({
        targetUser: adminTarget,
        layouts: [
          layout(
            AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
            ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
            [AdminDashboardWidgetKey.QUICK_ACTIONS],
          ),
        ],
      });
      const orgResult = await orgCase.service.getManagedLayout(superadmin, {
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: TARGET_USER_ID,
      });
      expect(dataOf<ManagedLayoutData>(orgResult).source).toBe('ORG_DEFAULT');

      const systemCase = makeService({ targetUser: adminTarget });
      const systemResult = await systemCase.service.getManagedLayout(
        superadmin,
        {
          scope: AdminDashboardLayoutScope.USER_OVERRIDE,
          scopeKey: TARGET_USER_ID,
        },
      );
      const systemData = dataOf<ManagedLayoutData>(systemResult);
      expect(systemData.source).toBe('SYSTEM_DEFAULT');
      expect(systemData.widgets.map((w) => w.key)).toEqual(
        ADMIN_DASHBOARD_DEFAULT_WIDGETS,
      );
    });

    it('filters widgets the target role cannot view', async () => {
      const { service } = makeService({
        targetUser: adminTarget,
        layouts: [
          layout(AdminDashboardLayoutScope.USER_OVERRIDE, TARGET_USER_ID, [
            AdminDashboardWidgetKey.STATS_OVERVIEW,
            AdminDashboardWidgetKey.BILLING_SNAPSHOT,
          ]),
        ],
      });
      const result = await service.getManagedLayout(superadmin, {
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: TARGET_USER_ID,
      });
      const data = dataOf<ManagedLayoutData>(result);
      expect(data.widgets.map((w) => w.key)).toEqual([
        AdminDashboardWidgetKey.STATS_OVERVIEW,
      ]);
    });
  });

  describe('saving layouts', () => {
    it('saves a role default for the superadmin', async () => {
      const { service, layoutRepository } = makeService({});
      await service.saveManagedRoleLayout(superadmin, {
        roleSlug: 'admin',
        widgets: [{ key: AdminDashboardWidgetKey.STATS_OVERVIEW, order: 0 }],
      });
      expect(layoutRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          orgId: ORG_ID,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: Roles.ADMIN,
          updatedBy: SUPERADMIN_ID,
        }),
      );
    });

    it('rejects role layouts for non admin-portal roles', async () => {
      const { service } = makeService({});
      await expect(
        service.saveManagedRoleLayout(superadmin, {
          roleSlug: Roles.DSP,
          widgets: [],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects widgets the target role cannot view', async () => {
      const { service } = makeService({ targetUser: adminTarget });
      await expect(
        service.saveManagedUserLayout(superadmin, {
          userId: TARGET_USER_ID,
          widgets: [
            { key: AdminDashboardWidgetKey.BILLING_SNAPSHOT, order: 0 },
          ],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('saves a user override and resets it back to the role default', async () => {
      const { service, layoutRepository } = makeService({
        targetUser: adminTarget,
      });
      const saved = await service.saveManagedUserLayout(superadmin, {
        userId: TARGET_USER_ID,
        widgets: [{ key: AdminDashboardWidgetKey.ANNOUNCEMENTS, order: 0 }],
      });
      expect(dataOf<ManagedLayoutData>(saved).userId).toBe(TARGET_USER_ID);
      expect(layoutRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: AdminDashboardLayoutScope.USER_OVERRIDE,
          scopeKey: TARGET_USER_ID,
          updatedBy: SUPERADMIN_ID,
        }),
      );

      await service.resetManagedUserLayout(superadmin, TARGET_USER_ID);
      expect(layoutRepository.delete).toHaveBeenCalledWith({
        orgId: ORG_ID,
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: TARGET_USER_ID,
      });
    });
  });
});
