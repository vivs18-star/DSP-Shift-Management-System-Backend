import { RbacModule } from '@common/constants';

/**
 * Quick-action buckets. They mirror the admin left-side navigation sections,
 * in the same order (see ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_ORDER).
 */
export enum AdminDashboardQuickActionCategory {
  OVERVIEW = 'OVERVIEW',
  PEOPLE = 'PEOPLE',
  SCHEDULING = 'SCHEDULING',
  COMPLIANCE_TRAINING = 'COMPLIANCE_TRAINING',
  COMMUNICATION = 'COMMUNICATION',
  RECORDS = 'RECORDS',
  AI = 'AI',
  BILLING = 'BILLING',
  SETTINGS = 'SETTINGS',
}

/** Bucket order, matching the left-side nav. */
export const ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_ORDER: AdminDashboardQuickActionCategory[] =
  [
    AdminDashboardQuickActionCategory.OVERVIEW,
    AdminDashboardQuickActionCategory.PEOPLE,
    AdminDashboardQuickActionCategory.SCHEDULING,
    AdminDashboardQuickActionCategory.COMPLIANCE_TRAINING,
    AdminDashboardQuickActionCategory.COMMUNICATION,
    AdminDashboardQuickActionCategory.RECORDS,
    AdminDashboardQuickActionCategory.AI,
    AdminDashboardQuickActionCategory.BILLING,
    AdminDashboardQuickActionCategory.SETTINGS,
  ];

export const ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_LABELS: Record<
  AdminDashboardQuickActionCategory,
  string
> = {
  [AdminDashboardQuickActionCategory.OVERVIEW]: 'Overview',
  [AdminDashboardQuickActionCategory.PEOPLE]: 'People',
  [AdminDashboardQuickActionCategory.SCHEDULING]: 'Scheduling',
  [AdminDashboardQuickActionCategory.COMPLIANCE_TRAINING]:
    'Compliance & Training',
  [AdminDashboardQuickActionCategory.COMMUNICATION]: 'Communication',
  [AdminDashboardQuickActionCategory.RECORDS]: 'Records',
  [AdminDashboardQuickActionCategory.AI]: 'AI',
  [AdminDashboardQuickActionCategory.BILLING]: 'Billing',
  [AdminDashboardQuickActionCategory.SETTINGS]: 'Settings',
};

export type AdminDashboardQuickActionDefinition = {
  /** Frontend route; also the key used by `disabledQuickActionPaths`. */
  path: string;
  label: string;
  category: AdminDashboardQuickActionCategory;
  rbacModule: RbacModule;
};

export type AdminDashboardQuickActionItem =
  AdminDashboardQuickActionDefinition & {
    categoryOrder: number;
    order: number;
    disabled: boolean;
  };

export type AdminDashboardQuickActionGroup = {
  category: AdminDashboardQuickActionCategory;
  label: string;
  categoryOrder: number;
  items: AdminDashboardQuickActionItem[];
};

const C = AdminDashboardQuickActionCategory;

export const ADMIN_DASHBOARD_QUICK_ACTION_CATALOG: AdminDashboardQuickActionDefinition[] =
  [
    // Overview
    {
      path: '/admin/action-center',
      label: 'Actions',
      category: C.OVERVIEW,
      rbacModule: RbacModule.ACTION_CENTER,
    },
    {
      path: '/admin/reports',
      label: 'Reports',
      category: C.OVERVIEW,
      rbacModule: RbacModule.REPORTS,
    },
    // People
    {
      path: '/admin/client-management',
      label: 'Clients',
      category: C.PEOPLE,
      rbacModule: RbacModule.CLIENTS,
    },
    {
      path: '/admin/care-coordinators',
      label: 'Coordinators',
      category: C.PEOPLE,
      rbacModule: RbacModule.CARE_COORDINATORS,
    },
    {
      path: '/admin/dsp-match',
      label: 'DSP Match',
      category: C.PEOPLE,
      rbacModule: RbacModule.DSP_MANAGEMENT,
    },
    {
      path: '/admin/dsp-management',
      label: 'DSPs',
      category: C.PEOPLE,
      rbacModule: RbacModule.DSP_MANAGEMENT,
    },
    {
      path: '/admin/groups',
      label: 'Groups',
      category: C.PEOPLE,
      rbacModule: RbacModule.GROUPS,
    },
    {
      path: '/admin/responsible-parties',
      label: 'Resp. Parties',
      category: C.PEOPLE,
      rbacModule: RbacModule.CLIENTS,
    },
    {
      path: '/admin/users',
      label: 'Users',
      category: C.PEOPLE,
      rbacModule: RbacModule.USERS,
    },
    // Scheduling
    {
      path: '/admin/blackout-times',
      label: 'Blackout Times',
      category: C.SCHEDULING,
      rbacModule: RbacModule.BLACKOUT_TIMES,
    },
    {
      path: '/admin/events',
      label: 'Events',
      category: C.SCHEDULING,
      rbacModule: RbacModule.EVENTS,
    },
    // Compliance & Training
    {
      path: '/admin/certifications-licenses',
      label: 'Certifications',
      category: C.COMPLIANCE_TRAINING,
      rbacModule: RbacModule.CERTIFICATIONS_LICENSES,
    },
    {
      path: '/admin/continuing-education',
      label: 'Education',
      category: C.COMPLIANCE_TRAINING,
      rbacModule: RbacModule.CONTINUING_EDUCATION,
    },
    {
      path: '/admin/training-hub',
      label: 'Training',
      category: C.COMPLIANCE_TRAINING,
      rbacModule: RbacModule.TRAINING_HUB,
    },
    // Communication
    {
      path: '/admin/announcements',
      label: 'Announcements',
      category: C.COMMUNICATION,
      rbacModule: RbacModule.ANNOUNCEMENTS,
    },
    {
      path: '/admin/chat',
      label: 'Chat',
      category: C.COMMUNICATION,
      rbacModule: RbacModule.MESSAGES,
    },
    {
      path: '/admin/release-updates',
      label: 'Releases',
      category: C.COMMUNICATION,
      rbacModule: RbacModule.RELEASE_UPDATES,
    },
    {
      path: '/admin/support-tickets',
      label: 'Tech Support',
      category: C.COMMUNICATION,
      rbacModule: RbacModule.SUPPORT_TICKETS,
    },
    // Records
    {
      path: '/admin/form-builder',
      label: 'Builder',
      category: C.RECORDS,
      rbacModule: RbacModule.FORM_BUILDER,
    },
    {
      path: '/admin/files',
      label: 'Files',
      category: C.RECORDS,
      rbacModule: RbacModule.FILES,
    },
    {
      path: '/admin/shifts',
      label: 'Shifts',
      category: C.RECORDS,
      rbacModule: RbacModule.WORK,
    },
    {
      path: '/admin/workflows',
      label: 'Workflows',
      category: C.RECORDS,
      rbacModule: RbacModule.WORKFLOWS,
    },
    // AI
    {
      path: '/admin/ai-analytics',
      label: 'AI Analytics',
      category: C.AI,
      rbacModule: RbacModule.AI_ANALYTICS,
    },
    {
      path: '/admin/ai-assist',
      label: 'AI Assist',
      category: C.AI,
      rbacModule: RbacModule.AI_ASSIST,
    },
    {
      path: '/admin/ai-assist/summarize',
      label: 'Summarize',
      category: C.AI,
      rbacModule: RbacModule.AI_ASSIST,
    },
    // Billing
    {
      path: '/admin/billing',
      label: 'Billing',
      category: C.BILLING,
      rbacModule: RbacModule.BILLING,
    },
    {
      path: '/admin/integrations',
      label: 'Integrations',
      category: C.BILLING,
      rbacModule: RbacModule.BILLING,
    },
    // Settings
    {
      path: '/admin/audit-logs',
      label: 'Audit Log',
      category: C.SETTINGS,
      rbacModule: RbacModule.AUDIT_LOGS,
    },
    {
      path: '/admin/email-alerts',
      label: 'Email Alerts',
      category: C.SETTINGS,
      rbacModule: RbacModule.EMAIL_ALERTS,
    },
    {
      path: '/admin/roles-permissions',
      label: 'Roles',
      category: C.SETTINGS,
      rbacModule: RbacModule.ROLES_PERMISSIONS,
    },
    {
      path: '/admin/settings',
      label: 'Settings',
      category: C.SETTINGS,
      rbacModule: RbacModule.SETTINGS,
    },
  ];

/** Case-insensitive alphabetical comparison of quick-action labels. */
export function compareQuickActionLabels(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
}

/**
 * Groups quick actions into nav-ordered buckets and sorts the items
 * alphabetically (case-insensitive) inside each bucket. Empty buckets are
 * omitted. Disabled (hidden) paths are kept but flagged `disabled: true` so
 * the user's show/hide preference is preserved.
 */
export function groupAdminDashboardQuickActions(
  definitions: AdminDashboardQuickActionDefinition[],
  disabledPaths: Iterable<string> = [],
): AdminDashboardQuickActionGroup[] {
  const disabled = new Set(disabledPaths);

  return ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_ORDER.map(
    (category, categoryOrder) => {
      const items = definitions
        .filter((definition) => definition.category === category)
        .slice()
        .sort((a, b) => compareQuickActionLabels(a.label, b.label))
        .map((definition, order) => ({
          ...definition,
          categoryOrder,
          order,
          disabled: disabled.has(definition.path),
        }));

      return {
        category,
        label: ADMIN_DASHBOARD_QUICK_ACTION_CATEGORY_LABELS[category],
        categoryOrder,
        items,
      };
    },
  ).filter((group) => group.items.length > 0);
}
