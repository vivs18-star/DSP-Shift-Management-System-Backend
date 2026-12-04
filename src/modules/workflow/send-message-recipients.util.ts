import { Repository } from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { WORKFLOW_MESSAGE_RECIPIENT_ROLES } from './types';

const CHAT_ELIGIBLE_SLUGS = [Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN];

export function normalizeSendMessageRecipientRoleIds(
  props: Record<string, unknown>,
): string[] {
  const allowed = new Set(Object.values(WORKFLOW_MESSAGE_RECIPIENT_ROLES));
  const raw = props.recipientRoleIds;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === 'string' && x.length > 0)
    .map((x) => x.toUpperCase())
    .filter((x) =>
      allowed.has(
        x as (typeof WORKFLOW_MESSAGE_RECIPIENT_ROLES)[keyof typeof WORKFLOW_MESSAGE_RECIPIENT_ROLES],
      ),
    );
}

export function normalizeSendMessageRecipientUserIds(
  props: Record<string, unknown>,
): string[] {
  const raw = props.recipientUserIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.length > 0);
}

function slugsForRecipientRole(role: string): string[] {
  if (role === WORKFLOW_MESSAGE_RECIPIENT_ROLES.DSP) {
    return [Roles.DSP];
  }
  if (role === WORKFLOW_MESSAGE_RECIPIENT_ROLES.ADMIN) {
    return [Roles.ADMIN, Roles.SUPERADMIN];
  }
  if (role === WORKFLOW_MESSAGE_RECIPIENT_ROLES.CARE_COORDINATOR) {
    return [Roles.CARE_COORDINATOR];
  }
  return [];
}

async function queryOrgUserIdsBySlugs(
  orgUserRepo: Repository<OrgUser>,
  orgId: string,
  slugs: string[],
  options?: { activeOnly?: boolean; limitToUserIds?: string[] },
): Promise<string[]> {
  if (slugs.length === 0) return [];

  const qb = orgUserRepo
    .createQueryBuilder('ou')
    .innerJoin('ou.user', 'u')
    .innerJoin('u.role', 'r')
    .select('u.id', 'id')
    .where('ou.orgId = :orgId', { orgId })
    .andWhere('u.deletedAt IS NULL')
    .andWhere('r.slug IN (:...slugs)', { slugs });

  if (options?.activeOnly) {
    qb.andWhere('u.status = :status', { status: UserStatus.ACTIVE });
  }
  if (options?.limitToUserIds && options.limitToUserIds.length > 0) {
    qb.andWhere('u.id IN (:...userIds)', {
      userIds: options.limitToUserIds,
    });
  }

  const rows = await qb.getRawMany<{ id: string }>();
  return rows.map((r) => r.id);
}

/**
 * SEND_MESSAGE recipients: optional per-role user picks narrow the audience (same as Email Alerts).
 * ALL_USERS with explicit picks → only those users; without picks → all chat-eligible active users.
 */
export async function resolveSendMessageRecipientUserIds(
  orgUserRepo: Repository<OrgUser>,
  orgId: string,
  props: Record<string, unknown>,
): Promise<string[]> {
  const roleIds = normalizeSendMessageRecipientRoleIds(props);
  const explicitIds = normalizeSendMessageRecipientUserIds(props);
  const result = new Set<string>();

  if (roleIds.length === 0) {
    if (explicitIds.length === 0) return [];
    const ids = await queryOrgUserIdsBySlugs(
      orgUserRepo,
      orgId,
      CHAT_ELIGIBLE_SLUGS,
      { limitToUserIds: explicitIds },
    );
    return ids;
  }

  if (roleIds.includes(WORKFLOW_MESSAGE_RECIPIENT_ROLES.ALL_USERS)) {
    if (explicitIds.length > 0) {
      const ids = await queryOrgUserIdsBySlugs(
        orgUserRepo,
        orgId,
        CHAT_ELIGIBLE_SLUGS,
        { limitToUserIds: explicitIds },
      );
      ids.forEach((id) => result.add(id));
      return [...result];
    }
    const ids = await queryOrgUserIdsBySlugs(
      orgUserRepo,
      orgId,
      CHAT_ELIGIBLE_SLUGS,
      { activeOnly: true },
    );
    ids.forEach((id) => result.add(id));
    return [...result];
  }

  for (const role of roleIds) {
    const slugs = slugsForRecipientRole(role);
    if (slugs.length === 0) continue;

    const explicitForRole =
      explicitIds.length > 0
        ? await queryOrgUserIdsBySlugs(orgUserRepo, orgId, slugs, {
            limitToUserIds: explicitIds,
          })
        : [];

    if (explicitForRole.length > 0) {
      explicitForRole.forEach((id) => result.add(id));
    } else {
      const allForRole = await queryOrgUserIdsBySlugs(
        orgUserRepo,
        orgId,
        slugs,
      );
      allForRole.forEach((id) => result.add(id));
    }
  }

  return [...result];
}
