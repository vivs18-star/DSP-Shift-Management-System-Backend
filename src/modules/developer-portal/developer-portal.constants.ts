/**
 * Developer Portal auth constants.
 *
 * Portal accounts are deliberately separate from DSP/Admin product users
 * (`users` table, `Roles` enum). See docs/DEVELOPER-PORTAL-AUTH.md.
 */

/** Roles a Developer Portal account can hold. */
export enum PortalRole {
  /** External developer: works inside exactly one organization. */
  DEVELOPER = 'DEVELOPER',
  /** External tenant admin: manages their own org's team and apps only. */
  TENANT_DEVELOPER_ADMIN = 'TENANT_DEVELOPER_ADMIN',
  /** Internal Altis role: approves users/apps/production across orgs (audited). */
  ALTIS_SYSTEM_ADMIN = 'ALTIS_SYSTEM_ADMIN',
}

/** Lifecycle of a portal account. Only ENABLED accounts can sign in or call APIs. */
export enum PortalUserStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ENABLED = 'ENABLED',
  DISABLED = 'DISABLED',
}

/** Fine-grained portal permissions, granted per role in PORTAL_ROLE_PERMISSIONS. */
export enum PortalPermission {
  /** Read own org context / apps. */
  APPS_READ = 'apps:read',
  /** Create and edit sandbox apps in own org. */
  APPS_WRITE = 'apps:write',
  /** View the team (portal users) of an org. */
  TEAM_READ = 'team:read',
  /** Change team member roles within an org (never to ALTIS_SYSTEM_ADMIN). */
  TEAM_MANAGE = 'team:manage',
  /** Approve / enable / disable portal user accounts. */
  USERS_APPROVE = 'users:approve',
  /** Assign any portal role, including internal roles. */
  ROLES_ASSIGN = 'roles:assign',
  /** Approve an app for Production access. */
  PRODUCTION_APPROVE = 'production:approve',
  /** Grant new API scopes to an app. */
  SCOPES_GRANT = 'scopes:grant',
  /** View raw (unmasked) client secrets. */
  SECRETS_VIEW_RAW = 'secrets:view-raw',
  /** Assign gateway routes and usage plans. */
  ROUTES_ASSIGN = 'routes:assign',
  /** Act on organizations other than the session org. */
  ORGS_CROSS_ACCESS = 'orgs:cross-access',
}

const DEVELOPER_PERMISSIONS: readonly PortalPermission[] = [
  PortalPermission.APPS_READ,
  PortalPermission.APPS_WRITE,
];

const TENANT_ADMIN_PERMISSIONS: readonly PortalPermission[] = [
  ...DEVELOPER_PERMISSIONS,
  PortalPermission.TEAM_READ,
  PortalPermission.TEAM_MANAGE,
];

/**
 * Least-privilege matrix. Tenant developer admins intentionally lack
 * PRODUCTION_APPROVE, SCOPES_GRANT, SECRETS_VIEW_RAW, ROUTES_ASSIGN,
 * ORGS_CROSS_ACCESS, USERS_APPROVE and ROLES_ASSIGN.
 */
export const PORTAL_ROLE_PERMISSIONS: Readonly<
  Record<PortalRole, readonly PortalPermission[]>
> = {
  [PortalRole.DEVELOPER]: DEVELOPER_PERMISSIONS,
  [PortalRole.TENANT_DEVELOPER_ADMIN]: TENANT_ADMIN_PERMISSIONS,
  [PortalRole.ALTIS_SYSTEM_ADMIN]: Object.values(PortalPermission),
};

/** Roles a tenant developer admin may hand out inside their own org. */
export const TENANT_ASSIGNABLE_PORTAL_ROLES: readonly PortalRole[] = [
  PortalRole.DEVELOPER,
  PortalRole.TENANT_DEVELOPER_ADMIN,
];

/** JWT `aud` claim for portal tokens; DSP/Admin tokens never carry it. */
export const PORTAL_TOKEN_AUDIENCE = 'dev-portal';
/** JWT `product` claim for portal tokens. */
export const PORTAL_PRODUCT = 'dev-portal';
/** JWT `token_use` claim for portal access tokens. */
export const PORTAL_TOKEN_USE = 'portal_access';
/** Portal access token lifetime in seconds (8 hours). */
export const PORTAL_ACCESS_TOKEN_TTL_SECONDS = 8 * 60 * 60;

export const PORTAL_PERMISSIONS_KEY = 'portalPermissions';

/** Audit actions recorded in portal_audit_logs. */
export enum PortalAuditAction {
  USER_STATUS_CHANGED = 'PORTAL_USER_STATUS_CHANGED',
  USER_ROLE_CHANGED = 'PORTAL_USER_ROLE_CHANGED',
  TEAM_ROLE_CHANGED = 'PORTAL_TEAM_ROLE_CHANGED',
  USERS_LISTED = 'PORTAL_USERS_LISTED',
  TEAM_VIEWED = 'PORTAL_TEAM_VIEWED',
}

export const isPortalRole = (value: unknown): value is PortalRole =>
  typeof value === 'string' &&
  (Object.values(PortalRole) as string[]).includes(value);

export const portalRoleHasPermission = (
  role: PortalRole,
  permission: PortalPermission,
): boolean => (PORTAL_ROLE_PERMISSIONS[role] ?? []).includes(permission);
