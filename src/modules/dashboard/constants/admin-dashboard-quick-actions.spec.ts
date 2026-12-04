import {
  ADMIN_DASHBOARD_QUICK_ACTION_CATALOG,
  ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_ORDER,
  AdminDashboardQuickActionCategory,
  AdminDashboardQuickActionDefinition,
  groupAdminDashboardQuickActions,
} from './admin-dashboard-quick-actions';
import { RbacModule } from '@common/constants';

describe('admin dashboard quick actions', () => {
  it('assigns every catalog entry a known category and a unique path', () => {
    const paths = ADMIN_DASHBOARD_QUICK_ACTION_CATALOG.map((a) => a.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const action of ADMIN_DASHBOARD_QUICK_ACTION_CATALOG) {
      expect(ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_ORDER).toContain(
        action.category,
      );
    }
  });

  it('orders buckets like the left nav', () => {
    const groups = groupAdminDashboardQuickActions(
      ADMIN_DASHBOARD_QUICK_ACTION_CATALOG,
    );
    expect(groups.map((g) => g.category)).toEqual([
      AdminDashboardQuickActionCategory.OVERVIEW,
      AdminDashboardQuickActionCategory.PEOPLE,
      AdminDashboardQuickActionCategory.SCHEDULING,
      AdminDashboardQuickActionCategory.COMPLIANCE_TRAINING,
      AdminDashboardQuickActionCategory.COMMUNICATION,
      AdminDashboardQuickActionCategory.RECORDS,
      AdminDashboardQuickActionCategory.AI,
      AdminDashboardQuickActionCategory.BILLING,
      AdminDashboardQuickActionCategory.SETTINGS,
    ]);
    expect(groups.map((g) => g.categoryOrder)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(groups[3].label).toBe('Compliance & Training');
  });

  it('sorts items alphabetically (case-insensitive) within each bucket', () => {
    const groups = groupAdminDashboardQuickActions(
      ADMIN_DASHBOARD_QUICK_ACTION_CATALOG,
    );
    for (const group of groups) {
      const labels = group.items.map((i) => i.label.toLowerCase());
      expect(labels).toEqual([...labels].sort());
      expect(group.items.map((i) => i.order)).toEqual(
        group.items.map((_, index) => index),
      );
    }

    const people = groups.find(
      (g) => g.category === AdminDashboardQuickActionCategory.PEOPLE,
    );
    expect(people?.items.map((i) => i.label)).toEqual([
      'Clients',
      'Coordinators',
      'DSP Match',
      'DSPs',
      'Groups',
      'Resp. Parties',
      'Users',
    ]);
  });

  it('sorts unordered input and ignores case', () => {
    const defs: AdminDashboardQuickActionDefinition[] = [
      {
        path: '/z',
        label: 'zeta',
        category: AdminDashboardQuickActionCategory.SETTINGS,
        rbacModule: RbacModule.SETTINGS,
      },
      {
        path: '/b',
        label: 'Beta',
        category: AdminDashboardQuickActionCategory.SETTINGS,
        rbacModule: RbacModule.SETTINGS,
      },
      {
        path: '/a',
        label: 'alpha',
        category: AdminDashboardQuickActionCategory.OVERVIEW,
        rbacModule: RbacModule.SETTINGS,
      },
    ];

    const groups = groupAdminDashboardQuickActions(defs, ['/b']);
    expect(groups.map((g) => g.category)).toEqual([
      AdminDashboardQuickActionCategory.OVERVIEW,
      AdminDashboardQuickActionCategory.SETTINGS,
    ]);
    expect(groups[1].items.map((i) => i.label)).toEqual(['Beta', 'zeta']);
    expect(groups[1].items.map((i) => i.disabled)).toEqual([true, false]);
    expect(groups[0].items[0].disabled).toBe(false);
  });
});
