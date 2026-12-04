import { RoleCategory, Roles } from '@common/constants';
import { isEligibleSupportTicketAssigneeRole } from './support-ticket-assignee.util';

describe('isEligibleSupportTicketAssigneeRole', () => {
  it('allows admin and superadmin', () => {
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: Roles.ADMIN,
        category: RoleCategory.SYSTEM,
      }),
    ).toBe(true);
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: Roles.SUPERADMIN,
        category: RoleCategory.SYSTEM,
      }),
    ).toBe(true);
  });

  it('allows custom employee roles', () => {
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: 'BILLING_SPECIALIST',
        category: RoleCategory.EMPLOYEE,
      }),
    ).toBe(true);
  });

  it('rejects dsp, care coordinator, and non-employee roles', () => {
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: Roles.DSP,
        category: RoleCategory.SYSTEM,
      }),
    ).toBe(false);
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: Roles.CARE_COORDINATOR,
        category: RoleCategory.SYSTEM,
      }),
    ).toBe(false);
    expect(
      isEligibleSupportTicketAssigneeRole({
        slug: 'EXTERNAL_VENDOR',
        category: RoleCategory.NON_EMPLOYEE,
      }),
    ).toBe(false);
  });
});
