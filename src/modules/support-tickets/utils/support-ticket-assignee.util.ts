import { RoleCategory, Roles } from '@common/constants';
import { Role } from '@modules/roles/entities/role.entity';

export const isEligibleSupportTicketAssigneeRole = (
  role?: Pick<Role, 'slug' | 'category'> | null,
): boolean => {
  if (!role?.slug) {
    return false;
  }

  const slug = role.slug.toUpperCase() as Roles;

  if (slug === Roles.ADMIN || slug === Roles.SUPERADMIN) {
    return true;
  }

  if (slug === Roles.DSP || slug === Roles.CARE_COORDINATOR) {
    return false;
  }

  return role.category === RoleCategory.EMPLOYEE;
};
