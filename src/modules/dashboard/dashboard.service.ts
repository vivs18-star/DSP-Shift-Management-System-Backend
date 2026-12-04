import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  FULL_MODULE_ACCESS_ROLE_SLUGS,
  Roles,
  RbacModule,
  SHIFT_STATUS,
  UserStatus,
} from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import {
  ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
  ADMIN_DASHBOARD_DEFAULT_WIDGETS,
  ADMIN_DASHBOARD_WIDGET_CATALOG,
  AdminDashboardWidgetKey,
  AdminDashboardWidgetSpan,
} from './constants/admin-dashboard-widgets';
import {
  ADMIN_DASHBOARD_QUICK_ACTION_CATALOG,
  AdminDashboardQuickActionGroup,
  groupAdminDashboardQuickActions,
} from './constants/admin-dashboard-quick-actions';
import { SaveDashboardLayoutDto } from './dto/save-dashboard-layout.dto';
import { SaveDashboardQuickActionPreferencesDto } from './dto/save-dashboard-quick-action-preferences.dto';
import {
  GetManagedDashboardLayoutQueryDto,
  SaveManagedRoleDashboardLayoutDto,
  SaveManagedUserDashboardLayoutDto,
} from './dto/manage-dashboard-layout.dto';
import {
  AdminDashboardLayout,
  AdminDashboardLayoutScope,
  AdminDashboardWidgetPlacement,
} from './entities/admin-dashboard-layout.entity';

type PermissionMap = Record<string, { canView: boolean }>;

/** Roles that use the admin dashboard layout customizer (not DSP/CC/Family portals). */
const ADMIN_PORTAL_EXCLUDED_ROLE_SLUGS = new Set<string>([
  Roles.DSP,
  Roles.CARE_COORDINATOR,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
]);

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepository: Repository<CareCoordinator>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
    @InjectRepository(AdminDashboardLayout)
    private readonly layoutRepository: Repository<AdminDashboardLayout>,
  ) {}

  async getStats(orgId: string) {
    const [
      activeDspRaw,
      activeClientRaw,
      activeCareCoordinators,
      totalDSPs,
      totalClients,
      totalCareCoordinators,
    ] = await Promise.all([
      this.visitRepository
        .createQueryBuilder('visit')
        .select('COUNT(DISTINCT visit.dspId)', 'count')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.endedAt IS NULL')
        .andWhere('visit.status = :runningStatus', {
          runningStatus: SHIFT_STATUS.RUNNING,
        })
        .getRawOne<{ count: string }>(),

      this.visitRepository
        .createQueryBuilder('visit')
        .select('COUNT(DISTINCT visit.clientId)', 'count')
        .where('visit.orgId = :orgId', { orgId })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.draft = :draft', { draft: false })
        .andWhere('visit.endedAt IS NULL')
        .andWhere('visit.status = :runningStatus', {
          runningStatus: SHIFT_STATUS.RUNNING,
        })
        .getRawOne<{ count: string }>(),

      this.careCoordinatorRepository
        .createQueryBuilder('cc')
        .leftJoin(
          CareCoordinatorPatient,
          'ccp',
          'ccp.careCoordinatorId = cc.id AND ccp.deletedAt IS NULL',
        )
        .where('cc.orgId = :orgId', { orgId })
        .andWhere('cc.deletedAt IS NULL')
        .andWhere('ccp.id IS NOT NULL')
        .getCount(),

      this.userRepository
        .createQueryBuilder('user')
        .innerJoin('user.role', 'role')
        .innerJoin('user.userOrgs', 'userOrg')
        .where('userOrg.orgId = :orgId', { orgId })
        .andWhere('role.slug = :slug', { slug: Roles.DSP })
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .getCount(),

      this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.orgId = :orgId', { orgId })
        .andWhere('patient.deletedAt IS NULL')
        .getCount(),

      this.careCoordinatorRepository
        .createQueryBuilder('cc')
        .where('cc.orgId = :orgId', { orgId })
        .andWhere('cc.deletedAt IS NULL')
        .getCount(),
    ]);

    const activeDSPs = Number(activeDspRaw?.count ?? 0);
    const activeClients = Number(activeClientRaw?.count ?? 0);

    return successResponse(
      {
        activeDSPs,
        activeClients,
        activeCareCoordinators,
        totalDSPs,
        totalClients,
        totalCareCoordinators,
      },
      'Dashboard stats fetched successfully',
    );
  }

  async getWidgetCatalog(user: AuthTokenPayload) {
    const permissionMap = await this.loadPermissionMap(user);
    const widgets = ADMIN_DASHBOARD_WIDGET_CATALOG.filter((widget) =>
      this.canViewModule(widget.rbacModule, user.role, permissionMap),
    ).map((widget) => ({
      key: widget.key,
      rbacModule: widget.rbacModule,
    }));

    return successResponse(
      { widgets },
      'Dashboard widget catalog fetched successfully',
    );
  }

  /**
   * Quick actions the current user may see, grouped into the left-nav buckets
   * (nav order) and sorted alphabetically within each bucket. Items the user
   * hid are kept and flagged `disabled: true`.
   */
  async getQuickActions(user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const permissionMap = await this.loadPermissionMap(user);
    const userOverride = await this.layoutRepository.findOne({
      where: {
        orgId,
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: this.requireUserId(user),
      },
    });

    const disabledQuickActionPaths = this.normalizeDisabledQuickActionPaths(
      userOverride?.disabledQuickActionPaths ?? [],
    );

    return successResponse(
      {
        groups: this.buildQuickActionGroups(
          user,
          permissionMap,
          disabledQuickActionPaths,
        ),
        disabledQuickActionPaths,
      },
      'Dashboard quick actions fetched successfully',
    );
  }

  async getLayout(user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const permissionMap = await this.loadPermissionMap(user);
    const roleSlug = user.role ?? ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY;

    const [userOverride, roleDefault, orgDefault] = await Promise.all([
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.USER_OVERRIDE,
          scopeKey: this.requireUserId(user),
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: roleSlug,
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
        },
      }),
    ]);

    const sourceLayout =
      userOverride ?? roleDefault ?? orgDefault ?? this.buildDefaultLayout();

    const allowedKeys = new Set(
      this.filterWidgetsByPermission(
        sourceLayout.widgets,
        user,
        permissionMap,
      ).map((widget) => widget.key),
    );

    const widgets = this.normalizeWidgets(sourceLayout.widgets).filter(
      (widget) => allowedKeys.has(widget.key),
    );

    const disabledQuickActionPaths = this.normalizeDisabledQuickActionPaths(
      userOverride?.disabledQuickActionPaths ?? [],
    );

    const quickActionGroups = this.buildQuickActionGroups(
      user,
      permissionMap,
      disabledQuickActionPaths,
    );

    return successResponse(
      {
        widgets,
        disabledQuickActionPaths,
        quickActionGroups,
        source: userOverride
          ? 'USER_OVERRIDE'
          : roleDefault
            ? 'ORG_ROLE_DEFAULT'
            : orgDefault
              ? 'ORG_DEFAULT'
              : 'SYSTEM_DEFAULT',
        roleSlug,
        canManageOrgDefault: this.canManageOrgDefault(user),
      },
      'Dashboard layout fetched successfully',
    );
  }

  async saveUserLayout(user: AuthTokenPayload, dto: SaveDashboardLayoutDto) {
    const orgId = this.requireOrgId(user);
    const permissionMap = await this.loadPermissionMap(user);
    const widgets = this.validateAndNormalizeWidgets(
      dto.widgets,
      user,
      permissionMap,
    );

    const userId = this.requireUserId(user);

    const disabledQuickActionPaths = this.normalizeDisabledQuickActionPaths(
      dto.disabledQuickActionPaths ??
        (
          await this.layoutRepository.findOne({
            where: {
              orgId,
              scope: AdminDashboardLayoutScope.USER_OVERRIDE,
              scopeKey: userId,
            },
          })
        )?.disabledQuickActionPaths ??
        [],
    );

    await this.upsertLayout({
      orgId,
      scope: AdminDashboardLayoutScope.USER_OVERRIDE,
      scopeKey: userId,
      widgets,
      disabledQuickActionPaths,
      updatedBy: userId,
    });

    return successResponse(
      { widgets, disabledQuickActionPaths },
      'Dashboard layout saved successfully',
    );
  }

  async saveQuickActionPreferences(
    user: AuthTokenPayload,
    dto: SaveDashboardQuickActionPreferencesDto,
  ) {
    const orgId = this.requireOrgId(user);
    const userId = this.requireUserId(user);
    const disabledQuickActionPaths = this.normalizeDisabledQuickActionPaths(
      dto.disabledPaths,
    );

    const existingOverride = await this.layoutRepository.findOne({
      where: {
        orgId,
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: userId,
      },
    });

    const widgets =
      existingOverride?.widgets ??
      (await this.resolveEffectiveLayoutWidgets(user, orgId));

    await this.upsertLayout({
      orgId,
      scope: AdminDashboardLayoutScope.USER_OVERRIDE,
      scopeKey: userId,
      widgets,
      disabledQuickActionPaths,
      updatedBy: userId,
    });

    return successResponse(
      { disabledQuickActionPaths },
      'Dashboard quick action preferences saved successfully',
    );
  }

  async saveOrgRoleDefault(
    user: AuthTokenPayload,
    dto: SaveDashboardLayoutDto,
  ) {
    if (!this.canManageOrgDefault(user)) {
      throw new ForbiddenException(
        'You do not have permission to update the organization dashboard default',
      );
    }

    const orgId = this.requireOrgId(user);
    const permissionMap = await this.loadPermissionMap(user);
    const widgets = this.validateAndNormalizeWidgets(
      dto.widgets,
      user,
      permissionMap,
    );
    const roleSlug = user.role ?? ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY;

    const userId = this.requireUserId(user);

    await this.upsertLayout({
      orgId,
      scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
      scopeKey: roleSlug,
      widgets,
      updatedBy: userId,
    });

    return successResponse(
      { widgets, roleSlug },
      'Organization dashboard default saved successfully',
    );
  }

  async resetUserLayout(user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const userId = this.requireUserId(user);

    await this.layoutRepository.delete({
      orgId,
      scope: AdminDashboardLayoutScope.USER_OVERRIDE,
      scopeKey: userId,
    });

    return successResponse(null, 'Dashboard layout reset successfully');
  }

  async listManageRoles(actor: AuthTokenPayload) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);

    const roles = await this.roleRepository.find({
      order: { name: 'ASC' },
    });

    const adminPortalRoles = roles.filter((role) =>
      this.isAdminPortalRoleSlug(role.slug),
    );

    const roleSlugs = adminPortalRoles.map((role) => role.slug);
    const roleDefaults =
      roleSlugs.length === 0
        ? []
        : await this.layoutRepository.find({
            where: {
              orgId,
              scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
              scopeKey: In(roleSlugs),
            },
          });

    const defaultKeys = new Set(roleDefaults.map((layout) => layout.scopeKey));

    return successResponse(
      {
        roles: adminPortalRoles.map((role) => ({
          id: role.id,
          name: role.name,
          slug: role.slug,
          isSystem: role.isSystem,
          hasRoleDefault: defaultKeys.has(role.slug),
        })),
      },
      'Dashboard manage roles fetched successfully',
    );
  }

  async listManageUsers(actor: AuthTokenPayload) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);

    const users = await this.userRepository
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role')
      .innerJoin('user.userOrgs', 'userOrg')
      .where('userOrg.orgId = :orgId', { orgId })
      .andWhere('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .getMany();

    const adminPortalUsers = users.filter((user) =>
      this.isAdminPortalRoleSlug(user.role?.slug),
    );

    const userIds = adminPortalUsers.map((user) => user.id);
    const overrides =
      userIds.length === 0
        ? []
        : await this.layoutRepository.find({
            where: {
              orgId,
              scope: AdminDashboardLayoutScope.USER_OVERRIDE,
              scopeKey: In(userIds),
            },
          });

    const overrideKeys = new Set(overrides.map((layout) => layout.scopeKey));

    return successResponse(
      {
        users: adminPortalUsers.map((user) => ({
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          roleSlug: user.role.slug,
          roleName: user.role.name,
          hasUserOverride: overrideKeys.has(user.id),
        })),
      },
      'Dashboard manage users fetched successfully',
    );
  }

  async getManagedLayout(
    actor: AuthTokenPayload,
    query: GetManagedDashboardLayoutQueryDto,
  ) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);

    if (query.scope === AdminDashboardLayoutScope.ORG_ROLE_DEFAULT) {
      return this.getManagedRoleLayout(orgId, query.scopeKey);
    }

    if (query.scope === AdminDashboardLayoutScope.USER_OVERRIDE) {
      return this.getManagedUserLayout(orgId, query.scopeKey);
    }

    throw new BadRequestException('Unsupported dashboard layout scope');
  }

  async saveManagedRoleLayout(
    actor: AuthTokenPayload,
    dto: SaveManagedRoleDashboardLayoutDto,
  ) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);
    const roleSlug = this.requireAdminPortalRoleSlug(dto.roleSlug);
    await this.requireRoleBySlug(roleSlug);

    const permissionMap = await this.loadPermissionMapForRoleSlug(roleSlug);
    const widgets = this.validateAndNormalizeWidgetsForRole(
      dto.widgets,
      roleSlug,
      permissionMap,
    );

    await this.upsertLayout({
      orgId,
      scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
      scopeKey: roleSlug,
      widgets,
      updatedBy: this.requireUserId(actor),
    });

    return successResponse(
      { widgets, roleSlug },
      'Role dashboard default saved successfully',
    );
  }

  async saveManagedUserLayout(
    actor: AuthTokenPayload,
    dto: SaveManagedUserDashboardLayoutDto,
  ) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);
    const targetUser = await this.requireOrgAdminPortalUser(orgId, dto.userId);
    const roleSlug = targetUser.role.slug;

    const permissionMap = await this.loadPermissionMapForRoleSlug(roleSlug);
    const widgets = this.validateAndNormalizeWidgetsForRole(
      dto.widgets,
      roleSlug,
      permissionMap,
    );

    const disabledQuickActionPaths = this.normalizeDisabledQuickActionPaths(
      dto.disabledQuickActionPaths ??
        (
          await this.layoutRepository.findOne({
            where: {
              orgId,
              scope: AdminDashboardLayoutScope.USER_OVERRIDE,
              scopeKey: targetUser.id,
            },
          })
        )?.disabledQuickActionPaths ??
        [],
    );

    await this.upsertLayout({
      orgId,
      scope: AdminDashboardLayoutScope.USER_OVERRIDE,
      scopeKey: targetUser.id,
      widgets,
      disabledQuickActionPaths,
      updatedBy: this.requireUserId(actor),
    });

    return successResponse(
      {
        widgets,
        disabledQuickActionPaths,
        userId: targetUser.id,
        roleSlug,
      },
      'User dashboard layout saved successfully',
    );
  }

  async resetManagedUserLayout(actor: AuthTokenPayload, userId: string) {
    this.assertSuperadmin(actor);
    const orgId = this.requireOrgId(actor);
    await this.requireOrgAdminPortalUser(orgId, userId);

    await this.layoutRepository.delete({
      orgId,
      scope: AdminDashboardLayoutScope.USER_OVERRIDE,
      scopeKey: userId,
    });

    return successResponse(null, 'User dashboard layout reset successfully');
  }

  private async getManagedRoleLayout(orgId: string, roleSlugRaw: string) {
    const roleSlug = this.requireAdminPortalRoleSlug(roleSlugRaw);
    await this.requireRoleBySlug(roleSlug);

    const permissionMap = await this.loadPermissionMapForRoleSlug(roleSlug);

    const [roleDefault, orgDefault] = await Promise.all([
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: roleSlug,
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
        },
      }),
    ]);

    const sourceLayout = roleDefault ?? orgDefault ?? this.buildDefaultLayout();
    const widgets = this.filterNormalizedWidgets(
      sourceLayout.widgets,
      roleSlug,
      permissionMap,
    );

    return successResponse(
      {
        widgets,
        disabledQuickActionPaths: [],
        source: roleDefault
          ? 'ORG_ROLE_DEFAULT'
          : orgDefault
            ? 'ORG_DEFAULT'
            : 'SYSTEM_DEFAULT',
        scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
        scopeKey: roleSlug,
        roleSlug,
        label: roleSlug,
        canManage: true,
      },
      'Managed role dashboard layout fetched successfully',
    );
  }

  private async getManagedUserLayout(orgId: string, userId: string) {
    const targetUser = await this.requireOrgAdminPortalUser(orgId, userId);
    const roleSlug = targetUser.role.slug;
    const permissionMap = await this.loadPermissionMapForRoleSlug(roleSlug);

    const [userOverride, roleDefault, orgDefault] = await Promise.all([
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.USER_OVERRIDE,
          scopeKey: targetUser.id,
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: roleSlug,
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
        },
      }),
    ]);

    const sourceLayout =
      userOverride ?? roleDefault ?? orgDefault ?? this.buildDefaultLayout();
    const widgets = this.filterNormalizedWidgets(
      sourceLayout.widgets,
      roleSlug,
      permissionMap,
    );

    return successResponse(
      {
        widgets,
        disabledQuickActionPaths: this.normalizeDisabledQuickActionPaths(
          userOverride?.disabledQuickActionPaths ?? [],
        ),
        source: userOverride
          ? 'USER_OVERRIDE'
          : roleDefault
            ? 'ORG_ROLE_DEFAULT'
            : orgDefault
              ? 'ORG_DEFAULT'
              : 'SYSTEM_DEFAULT',
        scope: AdminDashboardLayoutScope.USER_OVERRIDE,
        scopeKey: targetUser.id,
        roleSlug,
        userId: targetUser.id,
        label: `${targetUser.firstName} ${targetUser.lastName}`.trim(),
        canManage: true,
      },
      'Managed user dashboard layout fetched successfully',
    );
  }

  private async upsertLayout(input: {
    orgId: string;
    scope: AdminDashboardLayoutScope;
    scopeKey: string;
    widgets: AdminDashboardWidgetPlacement[];
    disabledQuickActionPaths?: string[] | null;
    updatedBy: string;
  }): Promise<void> {
    const existing = await this.layoutRepository.findOne({
      where: {
        orgId: input.orgId,
        scope: input.scope,
        scopeKey: input.scopeKey,
      },
    });

    if (existing) {
      existing.widgets = input.widgets;
      if (input.disabledQuickActionPaths !== undefined) {
        existing.disabledQuickActionPaths = input.disabledQuickActionPaths;
      }
      existing.updatedBy = input.updatedBy;
      await this.layoutRepository.save(existing);
      return;
    }

    await this.layoutRepository.save({
      orgId: input.orgId,
      scope: input.scope,
      scopeKey: input.scopeKey,
      widgets: input.widgets,
      disabledQuickActionPaths: input.disabledQuickActionPaths ?? null,
      updatedBy: input.updatedBy,
    });
  }

  private async resolveEffectiveLayoutWidgets(
    user: AuthTokenPayload,
    orgId: string,
  ): Promise<AdminDashboardWidgetPlacement[]> {
    const permissionMap = await this.loadPermissionMap(user);
    const roleSlug = user.role ?? ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY;

    const [roleDefault, orgDefault] = await Promise.all([
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: roleSlug,
        },
      }),
      this.layoutRepository.findOne({
        where: {
          orgId,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
        },
      }),
    ]);

    const sourceLayout = roleDefault ?? orgDefault ?? this.buildDefaultLayout();
    const allowedKeys = new Set(
      this.filterWidgetsByPermission(
        sourceLayout.widgets,
        user,
        permissionMap,
      ).map((widget) => widget.key),
    );

    return this.normalizeWidgets(sourceLayout.widgets).filter((widget) =>
      allowedKeys.has(widget.key),
    );
  }

  private buildQuickActionGroups(
    user: AuthTokenPayload,
    permissionMap: PermissionMap,
    disabledQuickActionPaths: string[],
  ): AdminDashboardQuickActionGroup[] {
    return groupAdminDashboardQuickActions(
      ADMIN_DASHBOARD_QUICK_ACTION_CATALOG.filter((action) =>
        this.canViewModule(action.rbacModule, user.role, permissionMap),
      ),
      disabledQuickActionPaths,
    );
  }

  private normalizeDisabledQuickActionPaths(paths: string[]): string[] {
    return [
      ...new Set(
        paths
          .map((path) => path.trim())
          .filter((path) => path.length > 0 && path.startsWith('/')),
      ),
    ];
  }

  private requireUserId(user: AuthTokenPayload): string {
    if (!user.id) {
      throw new BadRequestException('User not found');
    }

    return user.id;
  }

  private requireOrgId(user: AuthTokenPayload): string {
    if (!user.org_id) {
      throw new BadRequestException('Organization not found');
    }

    return user.org_id;
  }

  private canManageOrgDefault(user: AuthTokenPayload): boolean {
    return (
      user.role === Roles.SUPERADMIN ||
      user.role === Roles.ADMIN ||
      Boolean(user.is_seeded_superadmin)
    );
  }

  private assertSuperadmin(user: AuthTokenPayload): void {
    if (user.role === Roles.SUPERADMIN || Boolean(user.is_seeded_superadmin)) {
      return;
    }

    throw new ForbiddenException(
      'Only superadmins can manage dashboards for other roles and users',
    );
  }

  private isAdminPortalRoleSlug(slug: string | undefined | null): boolean {
    if (!slug) return false;
    return !ADMIN_PORTAL_EXCLUDED_ROLE_SLUGS.has(slug.toUpperCase());
  }

  private requireAdminPortalRoleSlug(slug: string): string {
    const normalized = slug.trim().toUpperCase();
    if (!this.isAdminPortalRoleSlug(normalized)) {
      throw new BadRequestException(
        'Dashboard layouts are only managed for admin portal roles',
      );
    }
    return normalized;
  }

  private async requireRoleBySlug(roleSlug: string): Promise<Role> {
    const role = await this.roleRepository.findOne({
      where: { slug: roleSlug },
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return role;
  }

  private async requireOrgAdminPortalUser(
    orgId: string,
    userId: string,
  ): Promise<User> {
    const user = await this.userRepository
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role')
      .innerJoin('user.userOrgs', 'userOrg')
      .where('user.id = :userId', { userId })
      .andWhere('userOrg.orgId = :orgId', { orgId })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user) {
      throw new NotFoundException('User not found in organization');
    }

    if (!this.isAdminPortalRoleSlug(user.role?.slug)) {
      throw new BadRequestException(
        'Dashboard layouts are only managed for admin portal users',
      );
    }

    return user;
  }

  private filterNormalizedWidgets(
    widgets: AdminDashboardWidgetPlacement[],
    roleSlug: string,
    permissionMap: PermissionMap,
  ): AdminDashboardWidgetPlacement[] {
    const allowedKeys = new Set(
      this.filterWidgetsByPermission(
        widgets,
        { role: roleSlug },
        permissionMap,
      ).map((widget) => widget.key),
    );

    return this.normalizeWidgets(widgets).filter((widget) =>
      allowedKeys.has(widget.key),
    );
  }

  private validateAndNormalizeWidgetsForRole(
    widgets: AdminDashboardWidgetPlacement[],
    roleSlug: string,
    permissionMap: PermissionMap,
  ): AdminDashboardWidgetPlacement[] {
    const normalized = this.normalizeWidgets(widgets);
    const allowed = this.filterNormalizedWidgets(
      normalized,
      roleSlug,
      permissionMap,
    );

    if (allowed.length !== normalized.length) {
      throw new ForbiddenException(
        'One or more dashboard widgets are not allowed for this role',
      );
    }

    return allowed;
  }

  private async loadPermissionMapForRoleSlug(
    roleSlug: string,
  ): Promise<PermissionMap> {
    if (
      FULL_MODULE_ACCESS_ROLE_SLUGS.includes(
        roleSlug as (typeof FULL_MODULE_ACCESS_ROLE_SLUGS)[number],
      )
    ) {
      return Object.fromEntries(
        Object.values(RbacModule).map((module) => [module, { canView: true }]),
      );
    }

    const role = await this.roleRepository.findOne({
      where: { slug: roleSlug },
    });
    if (!role) {
      return {};
    }

    const permissions = await this.permissionRepository.find({
      where: { roleId: role.id },
    });

    return Object.fromEntries(
      permissions.map((permission) => [
        permission.module,
        { canView: permission.canView },
      ]),
    );
  }

  private buildDefaultLayout(): AdminDashboardLayout {
    return {
      id: '',
      orgId: '',
      scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
      scopeKey: ADMIN_DASHBOARD_DEFAULT_SCOPE_KEY,
      widgets: ADMIN_DASHBOARD_DEFAULT_WIDGETS.map((key, order) => ({
        key,
        order,
      })),
      disabledQuickActionPaths: null,
      updatedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  private normalizeWidgets(
    widgets: AdminDashboardWidgetPlacement[],
  ): AdminDashboardWidgetPlacement[] {
    const knownKeys = new Set(
      ADMIN_DASHBOARD_WIDGET_CATALOG.map((widget) => widget.key),
    );

    return [...widgets]
      .filter((widget) => knownKeys.has(widget.key as AdminDashboardWidgetKey))
      .sort((a, b) => a.order - b.order)
      .map((widget, index) => ({
        key: widget.key,
        order: index,
        span:
          widget.span === AdminDashboardWidgetSpan.HALF
            ? AdminDashboardWidgetSpan.HALF
            : AdminDashboardWidgetSpan.FULL,
      }));
  }

  private validateAndNormalizeWidgets(
    widgets: AdminDashboardWidgetPlacement[],
    user: AuthTokenPayload,
    permissionMap: PermissionMap,
  ): AdminDashboardWidgetPlacement[] {
    const normalized = this.normalizeWidgets(widgets);
    const allowed = this.filterWidgetsByPermission(
      normalized,
      user,
      permissionMap,
    );

    if (allowed.length !== normalized.length) {
      throw new ForbiddenException(
        'One or more dashboard widgets are not allowed for this user',
      );
    }

    return allowed;
  }

  private filterWidgetsByPermission(
    widgets: AdminDashboardWidgetPlacement[],
    user: AuthTokenPayload,
    permissionMap: PermissionMap,
  ): AdminDashboardWidgetPlacement[] {
    const catalogByKey = new Map(
      ADMIN_DASHBOARD_WIDGET_CATALOG.map((widget) => [widget.key, widget]),
    );

    return widgets.filter((widget) => {
      const definition = catalogByKey.get(
        widget.key as AdminDashboardWidgetKey,
      );
      if (!definition) return false;
      return this.canViewModule(
        definition.rbacModule,
        user.role,
        permissionMap,
      );
    });
  }

  private canViewModule(
    module: RbacModule,
    roleSlug: string | undefined,
    permissionMap: PermissionMap,
  ): boolean {
    if (
      roleSlug &&
      FULL_MODULE_ACCESS_ROLE_SLUGS.includes(
        roleSlug as (typeof FULL_MODULE_ACCESS_ROLE_SLUGS)[number],
      )
    ) {
      return true;
    }

    return Boolean(permissionMap[module]?.canView);
  }

  private async loadPermissionMap(
    user: AuthTokenPayload,
  ): Promise<PermissionMap> {
    if (
      user.role &&
      FULL_MODULE_ACCESS_ROLE_SLUGS.includes(
        user.role as (typeof FULL_MODULE_ACCESS_ROLE_SLUGS)[number],
      )
    ) {
      return Object.fromEntries(
        Object.values(RbacModule).map((module) => [module, { canView: true }]),
      );
    }

    const userInfo = await this.userRepository.findOne({
      where: { id: user.id },
      relations: ['role'],
    });

    if (!userInfo?.role?.id) {
      return {};
    }

    const permissions = await this.permissionRepository.find({
      where: { roleId: userInfo.role.id },
    });

    return Object.fromEntries(
      permissions.map((permission) => [
        permission.module,
        { canView: permission.canView },
      ]),
    );
  }
}
