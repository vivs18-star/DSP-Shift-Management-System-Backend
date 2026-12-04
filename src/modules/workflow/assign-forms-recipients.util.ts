import { IsNull, Repository } from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';

export const WORKFLOW_ASSIGN_FORMS_ALL = 'ALL';

export const WORKFLOW_ASSIGN_FORMS_ROLES = {
  DSP: 'DSP',
  ADMIN: 'ADMIN',
  CARE_COORDINATOR: 'CARE_COORDINATOR',
} as const;

export type WorkflowAssignFormsRole =
  (typeof WORKFLOW_ASSIGN_FORMS_ROLES)[keyof typeof WORKFLOW_ASSIGN_FORMS_ROLES];

const ALLOWED_ROLES = new Set<string>(
  Object.values(WORKFLOW_ASSIGN_FORMS_ROLES),
);

function slugsForAssignFormsRole(role: WorkflowAssignFormsRole): string[] {
  if (role === WORKFLOW_ASSIGN_FORMS_ROLES.DSP) {
    return [Roles.DSP];
  }
  if (role === WORKFLOW_ASSIGN_FORMS_ROLES.ADMIN) {
    return [Roles.ADMIN, Roles.SUPERADMIN];
  }
  if (role === WORKFLOW_ASSIGN_FORMS_ROLES.CARE_COORDINATOR) {
    return [Roles.CARE_COORDINATOR];
  }
  return [];
}

export function getAssignToAssociatedDsps(
  props: Record<string, unknown>,
): boolean {
  if (props.assignToAssociatedDsps !== undefined) {
    return props.assignToAssociatedDsps !== false;
  }
  if (props.assignToAssociatedClients !== undefined) {
    return props.assignToAssociatedClients !== false;
  }
  return true;
}

/** @deprecated Use getAssignToAssociatedDsps */
export function getAssignToAssociatedClients(
  props: Record<string, unknown>,
): boolean {
  return getAssignToAssociatedDsps(props);
}

export function normalizeAssignFormsAssigneeRoles(
  props: Record<string, unknown>,
): WorkflowAssignFormsRole[] {
  const raw = props.assigneeRoles;
  if (!Array.isArray(raw)) return [];
  const roles = raw
    .filter((x): x is string => typeof x === 'string' && x.length > 0)
    .map((x) => x.toUpperCase())
    .filter((x): x is WorkflowAssignFormsRole => ALLOWED_ROLES.has(x));
  return [...new Set(roles)];
}

export function normalizeAssignFormsAssigneeSelections(
  props: Record<string, unknown>,
): Partial<Record<WorkflowAssignFormsRole, string[]>> {
  const raw = props.assigneeSelections;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const result: Partial<Record<WorkflowAssignFormsRole, string[]>> = {};
  for (const role of ALLOWED_ROLES) {
    const value = (raw as Record<string, unknown>)[role];
    if (!Array.isArray(value)) continue;
    result[role as WorkflowAssignFormsRole] = value.filter(
      (x): x is string => typeof x === 'string' && x.length > 0,
    );
  }
  return result;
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
  return rows.map((row) => row.id);
}

export async function resolveClientAssociatedDspIds(
  caregiverPatientRepo: Repository<CaregiverPatient>,
  orgUserRepo: Repository<OrgUser>,
  orgId: string,
  clientId: string,
): Promise<string[]> {
  const dspLinks = await caregiverPatientRepo.find({
    where: { clientId, deletedAt: IsNull() },
    select: ['userId'],
  });
  const candidateIds = [...new Set(dspLinks.map((link) => link.userId))];
  if (candidateIds.length === 0) {
    return [];
  }

  return queryOrgUserIdsBySlugs(orgUserRepo, orgId, [Roles.DSP], {
    activeOnly: true,
    limitToUserIds: candidateIds,
  });
}

export async function resolveAssignFormsRecipientUserIds(
  orgUserRepo: Repository<OrgUser>,
  caregiverPatientRepo: Repository<CaregiverPatient>,
  orgId: string,
  triggerClientId: string,
  props: Record<string, unknown>,
): Promise<string[]> {
  const assigneeRoles = normalizeAssignFormsAssigneeRoles(props);
  const assigneeSelections = normalizeAssignFormsAssigneeSelections(props);
  const result = new Set<string>();

  for (const role of assigneeRoles) {
    const selections = assigneeSelections[role] ?? [];
    const usesAll = selections.includes(WORKFLOW_ASSIGN_FORMS_ALL);
    const slugs = slugsForAssignFormsRole(role);

    if (role === WORKFLOW_ASSIGN_FORMS_ROLES.DSP && usesAll) {
      const ids = await resolveClientAssociatedDspIds(
        caregiverPatientRepo,
        orgUserRepo,
        orgId,
        triggerClientId,
      );
      ids.forEach((id) => result.add(id));
      continue;
    }

    if (usesAll) {
      const ids = await queryOrgUserIdsBySlugs(orgUserRepo, orgId, slugs, {
        activeOnly: true,
      });
      ids.forEach((id) => result.add(id));
      continue;
    }

    const specificIds = selections.filter(
      (id) => id !== WORKFLOW_ASSIGN_FORMS_ALL,
    );
    if (specificIds.length === 0) continue;

    const ids = await queryOrgUserIdsBySlugs(orgUserRepo, orgId, slugs, {
      limitToUserIds: specificIds,
    });
    ids.forEach((id) => result.add(id));
  }

  return [...result];
}

export async function countValidAssignFormsRecipientUserIds(
  orgUserRepo: Repository<OrgUser>,
  orgId: string,
  role: WorkflowAssignFormsRole,
  userIds: string[],
): Promise<number> {
  const slugs = slugsForAssignFormsRole(role);
  const ids = await queryOrgUserIdsBySlugs(orgUserRepo, orgId, slugs, {
    limitToUserIds: userIds,
  });
  return ids.length;
}
