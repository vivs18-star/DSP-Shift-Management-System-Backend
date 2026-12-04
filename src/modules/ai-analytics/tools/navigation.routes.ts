/** Admin portal route keys → paths (must match RiverGrandFrontend ROUTES). */
export const ADMIN_ANALYTICS_ROUTES: Record<
  string,
  { path: string; label: string }
> = {
  ADMIN_DASHBOARD: { path: '/admin/dashboard', label: 'Admin Dashboard' },
  ADMIN_REPORTS: { path: '/admin/reports', label: 'Reports' },
  ADMIN_BILLING: { path: '/admin/billing', label: 'Billing' },
  ADMIN_PENDING_HOURS: {
    path: '/admin/reports/pending-hours',
    label: 'Pending Hours Report',
  },
  ADMIN_AI_ASSIST: { path: '/admin/ai-assist', label: 'AI Assist' },
  ADMIN_AI_ASSIST_QUEUE: {
    path: '/admin/ai-assist/queue',
    label: 'AI Review Queue',
  },
  ADMIN_ACTION_CENTER: { path: '/admin/action-center', label: 'Action Center' },
  ADMIN_SUPPORT_TICKETS: {
    path: '/admin/support-tickets',
    label: 'Support Tickets',
  },
  ADMIN_CLIENT_MANAGEMENT: {
    path: '/admin/client-management',
    label: 'Client Management',
  },
  ADMIN_DSP_MANAGEMENT: {
    path: '/admin/dsp-management',
    label: 'DSP Management',
  },
  ADMIN_SHIFTS: { path: '/admin/shifts', label: 'Shifts & Visits' },
  ADMIN_AUDIT_LOGS: { path: '/admin/audit-logs', label: 'Audit Logs' },
  ADMIN_CERTIFICATIONS: {
    path: '/admin/certifications-licenses',
    label: 'Certifications & Licenses',
  },
  ADMIN_TRAINING_HUB: { path: '/admin/training-hub', label: 'Training Hub' },
  ADMIN_BLACKOUT_TIMES: {
    path: '/admin/blackout-times',
    label: 'Blackout Times',
  },
  ADMIN_DSP_AVAILABILITY: {
    path: '/admin/dsp-availability',
    label: 'DSP Availability',
  },
};

export function resolveNavigateAdmin(
  routeKey: string,
  reason?: string,
): ToolNavigateResult {
  const entry = ADMIN_ANALYTICS_ROUTES[routeKey];
  if (!entry) {
    return {
      tool: 'navigate_admin',
      error: `Unknown route_key: ${routeKey}`,
      available_route_keys: Object.keys(ADMIN_ANALYTICS_ROUTES),
    };
  }
  return {
    tool: 'navigate_admin',
    route_key: routeKey,
    path: entry.path,
    label: entry.label,
    reason: reason || `Open ${entry.label}`,
    deep_link: true,
  };
}

export type ToolNavigateResult = Record<string, unknown> & {
  tool: string;
  route_key?: string;
  path?: string;
  label?: string;
  reason?: string;
  deep_link?: boolean;
  error?: string;
  available_route_keys?: string[];
};
