import { BadRequestException } from '@nestjs/common';
import { Brackets, SelectQueryBuilder } from 'typeorm';
import { getSeededSuperAdminEmail, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { normalizeEmail } from '@helper/commonHelper';
import { User } from './entities/user.entity';

/** Never exposed via user read APIs (also use `select: false` on the entity). */
export const USER_SENSITIVE_READ_FIELDS = [
  'password',
  'resetPassToken',
  'loginOtpToken',
  'resetOtpFailedAttempts',
  'resetOtpLockUntil',
  'loginOtpFailedAttempts',
  'loginOtpLockUntil',
  'deletedAt',
  'deletedBy',
] as const;

const SENSITIVE_READ_FIELD_SET = new Set<string>(USER_SENSITIVE_READ_FIELDS);

/**
 * User entity columns clients may request through `columns[]` on read APIs.
 * Relation fields (`role`, `userOrgs`, …) are loaded separately and are not valid here.
 */
export const USER_API_SELECTABLE_COLUMNS = [
  'id',
  'firstName',
  'lastName',
  'email',
  'phone',
  'allowOneToTwoCare',
  'address',
  'city',
  'zipCode',
  'state',
  'county',
  'stateCounties',
  'roleId',
  'status',
  'authProvider',
  'twoFactorEnabled',
  'mustChangePassword',
  'profileImageFileId',
  'preferredLanguage',
  'preferredTimezone',
  'gender',
  'dateOfBirth',
  'preferredCommunicationMethod',
  'uiScaleDesktop',
  'uiScaleMobile',
  'welcomePreferencesCompletedAt',
  'createdAt',
  'updatedAt',
  'activatedAt',
  'createdBy',
  'updatedBy',
] as const;

const SELECTABLE_COLUMN_SET = new Set<string>(USER_API_SELECTABLE_COLUMNS);

/** Allowed in `columns[]` but loaded via relations, not `user.*` selects. */
export const USER_VIRTUAL_READ_COLUMNS = ['role'] as const;

const VIRTUAL_READ_COLUMN_SET = new Set<string>(USER_VIRTUAL_READ_COLUMNS);

export function normalizeColumnsQueryParam(
  columns?: string | string[],
): string[] | undefined {
  if (columns == null) {
    return undefined;
  }
  if (typeof columns === 'string') {
    return [columns];
  }
  return columns;
}

function assertColumnsAllowed(requested: string[]): void {
  for (const column of requested) {
    if (SENSITIVE_READ_FIELD_SET.has(column)) {
      throw new BadRequestException(`Column "${column}" is not allowed`);
    }
    if (VIRTUAL_READ_COLUMN_SET.has(column)) {
      continue;
    }
    if (!SELECTABLE_COLUMN_SET.has(column)) {
      throw new BadRequestException(`Unknown column "${column}"`);
    }
  }
}

/** Merges defaults with validated optional columns for TypeORM `user.*` selects. */
export function resolveUserReadColumns(
  defaultColumns: string[],
  columns?: string | string[],
): string[] {
  const requested = normalizeColumnsQueryParam(columns);
  if (!requested?.length) {
    return Array.from(new Set(defaultColumns));
  }
  assertColumnsAllowed(requested);
  const entityColumns = requested.filter(
    (column) => !VIRTUAL_READ_COLUMN_SET.has(column),
  );
  return Array.from(new Set([...defaultColumns, ...entityColumns]));
}

export function stripSensitiveUserFields<T extends Record<string, unknown>>(
  value: T,
): T {
  const sanitized = { ...value };
  for (const field of USER_SENSITIVE_READ_FIELDS) {
    delete sanitized[field];
  }
  return sanitized;
}

/**
 * Same visibility rules as `UserService.findAll` (org scope + SuperAdmin exceptions).
 * Expects `user`, `role`, and `userOrg` joins to already be present on the builder.
 */
export function applyUserVisibilityScopeForActor(
  queryBuilder: SelectQueryBuilder<User>,
  actor: AuthTokenPayload,
  orgId: string,
): void {
  const isSeededSuperAdmin =
    normalizeEmail(actor.email ?? '') ===
    normalizeEmail(getSeededSuperAdminEmail());
  const isSuperAdmin = actor.role === Roles.SUPERADMIN;

  queryBuilder.andWhere(
    new Brackets((qb) => {
      if (isSeededSuperAdmin) {
        qb.where('userOrg.orgId = :orgId', { orgId }).orWhere(
          'role.slug = :superadminSlug',
          { superadminSlug: Roles.SUPERADMIN },
        );
      } else if (isSuperAdmin) {
        qb.where(
          new Brackets((qb2) => {
            qb2
              .where('userOrg.orgId = :orgId', { orgId })
              .andWhere('role.slug != :superadminSlug', {
                superadminSlug: Roles.SUPERADMIN,
              });
          }),
        ).orWhere(
          new Brackets((qb2) => {
            qb2
              .where('role.slug = :superadminSlug', {
                superadminSlug: Roles.SUPERADMIN,
              })
              .andWhere('user.created_by = :inviterId', {
                inviterId: actor.id,
              });
          }),
        );
      } else {
        qb.where('userOrg.orgId = :orgId', { orgId }).andWhere(
          'role.slug != :superadminSlug',
          { superadminSlug: Roles.SUPERADMIN },
        );
      }
    }),
  );
}
