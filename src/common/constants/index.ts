export {
  PREFERRED_LANGUAGES,
  DEFAULT_PREFERRED_LANGUAGE,
  normalizePreferredLanguage,
  type PreferredLanguage,
} from './preferred-language';

export enum Roles {
  DSP = 'DSP',
  CARE_COORDINATOR = 'CARE_COORDINATOR',
  ADMIN = 'ADMIN',
  SUPERADMIN = 'SUPERADMIN',
  FAMILY = 'FAMILY',
  RESPONSIBLE_PARTY = 'RESPONSIBLE_PARTY',
}

export const UserRoleSlugs: Record<Roles, string> = {
  [Roles.CARE_COORDINATOR]: 'CARE_COORDINATOR',
  [Roles.ADMIN]: 'ADMIN',
  [Roles.DSP]: 'DSP',
  [Roles.SUPERADMIN]: 'SUPERADMIN',
  [Roles.FAMILY]: 'FAMILY',
  [Roles.RESPONSIBLE_PARTY]: 'RESPONSIBLE_PARTY',
};

export const DEFAULT_ORGANIZATION_NAME = 'Default Organization';

// Seeded SuperAdmin email (used to identify the original seeded SuperAdmin)
export const SEEDED_SUPERADMIN_EMAIL = 'superadmin@503cm.com';

/** Locked primary Super Admin (JWT is_seeded_superadmin). Override with SUPER_ADMIN_EMAIL. */
export const LOCKED_SUPER_ADMIN_EMAIL = 'riley@503cm.com';

export function getSeededSuperAdminEmail(): string {
  const configured = process.env.SUPER_ADMIN_EMAIL?.trim();
  return (configured || LOCKED_SUPER_ADMIN_EMAIL).toLowerCase();
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  INVITED = 'INVITED',
}

export enum AuthProvider {
  EMAIL = 'email',
  GOOGLE = 'google',
  FACEBOOK = 'facebook',
  GITHUB = 'github',
  TWITTER = 'twitter',
}

export const TEMPLATE_NAME = {
  FORGOT_PASSWORD: 'forgotPassword',
  ADMIN_RESET_PASSWORD: 'adminResetPassword',
  INVITE_USER: 'inviteUser',
  ROLE_PERMISSION_CHANGED: 'rolePermissionChanged',
  LOGIN_OTP: 'loginOtp',
  SUPPORT_TICKET_CONCLUSION: 'supportTicketConclusion',
  SUPPORT_TICKET_UPDATE: 'supportTicketUpdate',
  GEOFENCE_ALERT: 'geofenceAlert',
  SHIFT_FORM_DISPATCH: 'shiftFormDispatch',
  DSP_MATCH_OFFER: 'dspMatchOffer',
  DSP_APPLICATION_INVITE: 'dspApplicationInvite',
  CLIENT_CHECKLIST_READY: 'clientChecklistReady',
};

export const ACTIVITY_LOGS = {
  // AUTH
  LOGIN: 'Login',
  LOGIN_OTP_SENT: 'Login OTP Sent',
  LOGIN_OTP_VERIFIED: 'Login OTP Verified',
  LOGOUT: 'Logout',
  FORGOT_PASSWORD: 'Forgot Password',
  VERIFY_OTP: 'Verify OTP',
  RESET_PASSWORD: 'Reset Password',
  ADMIN_RESET_PASSWORD: 'Admin Reset Password',

  // USER
  CREATE_USER: 'Create User',
  UPDATE_USER: 'Update User',
  DELETE_USER: 'Delete User',
  REINVITE_USER: 'Reinvite User',

  // VISIT
  CREATE_VISIT: 'Create Visit',
  REOPEN_VISIT: 'Reopen Visit',

  // GROUP
  CREATE_GROUP: 'Create Group',
  UPDATE_GROUP: 'Update Group',
  DELETE_GROUP: 'Delete Group',

  // WORKFLOW
  CREATE_WORKFLOW: 'Create Workflow',
  UPDATE_WORKFLOW: 'Update Workflow',
  DELETE_WORKFLOW: 'Delete Workflow',
  ACTIVATE_WORKFLOW: 'Activate Workflow',
  DEACTIVATE_WORKFLOW: 'Deactivate Workflow',

  // ORGANIZATION
  UPDATE_SYSTEM_SETTINGS: 'Update System Settings',
  CARE_PLAN_RENEWAL_SCAN: 'Care Plan Renewal Scan',
  RECORD_CLIENT_RELATIONS_CALL: 'Record Client Relations Call',
};

export const SHIFT_STATUS = {
  RUNNING: 'RUNNING',
  DRAFT: 'DRAFT',
  COMPLETED: 'COMPLETED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  IN_REVIEW: 'IN_REVIEW',
  PENDING_CLOCKIN: 'PENDING_CLOCKIN',
  SCHEDULED: 'SCHEDULED',
};

export const LOGGER_CONTEXT = 'App';
export const DECORATOR_ROLES_KEY = 'roles';
export const RESET_PASS_TOKEN_EXPIRY_MINUTES = 10;
export const INVITE_TOKEN_EXPIRY_HOURS = 96;
export const OTP_MAX_VERIFICATION_ATTEMPTS = 5;
export const OTP_LOCKOUT_MINUTES = 15;
export const INVALID_VERIFICATION_CODE_MESSAGE = 'Invalid verification code';
export const OTP_TOO_MANY_ATTEMPTS_MESSAGE =
  'Too many failed attempts. Please try again later.';
export const AUTH_RATE_LIMIT_MESSAGE =
  'Too many requests. Please wait a minute and try again.';

// ---------- RBAC ----------
export enum RbacModule {
  DASHBOARD = 'DASHBOARD',
  CLIENTS = 'CLIENTS',
  CLIENT_HOURS = 'CLIENT_HOURS',
  CARE_COORDINATORS = 'CARE_COORDINATORS',
  DSP_MANAGEMENT = 'DSP_MANAGEMENT',
  USERS = 'USERS',
  GROUPS = 'GROUPS',
  WORK = 'WORK',
  MESSAGES = 'MESSAGES',
  ALERTS = 'ALERTS',
  EMAIL_ALERTS = 'EMAIL_ALERTS',
  FILES = 'FILES',
  WORKFLOWS = 'WORKFLOWS',
  REPORTS = 'REPORTS',
  AUDIT_LOGS = 'AUDIT_LOGS',
  SETTINGS = 'SETTINGS',
  ROLES_PERMISSIONS = 'ROLES_PERMISSIONS',
  FORM_BUILDER = 'FORM_BUILDER',
  FORMS = 'FORMS',
  BILLING = 'BILLING',
  ACTION_CENTER = 'ACTION_CENTER',
  AI_ASSIST = 'AI_ASSIST',
  AI_ANALYTICS = 'AI_ANALYTICS',
  CERTIFICATIONS_LICENSES = 'CERTIFICATIONS_LICENSES',
  CONTINUING_EDUCATION = 'CONTINUING_EDUCATION',
  SHIFT_SCHEDULING = 'SHIFT_SCHEDULING',
  DSP_AVAILABILITY = 'DSP_AVAILABILITY',
  BLACKOUT_TIMES = 'BLACKOUT_TIMES',
  SUPPORT_TICKETS = 'SUPPORT_TICKETS',
  ANNOUNCEMENTS = 'ANNOUNCEMENTS',
  RELEASE_UPDATES = 'RELEASE_UPDATES',
  EVENTS = 'EVENTS',
  TRAINING_HUB = 'TRAINING_HUB',
  HUMAN_REVIEW = 'HUMAN_REVIEW',
}

export enum RoleCategory {
  SYSTEM = 'SYSTEM',
  EMPLOYEE = 'EMPLOYEE',
  NON_EMPLOYEE = 'NON_EMPLOYEE',
}

export const SYSTEM_ROLE_SLUGS = [
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
];

/** Family and Designated Representative share one portal and one permission matrix. */
export const FAMILY_PORTAL_ROLE_SLUGS = [
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
] as const;

export function isFamilyPortalRole(slug: string | undefined | null): boolean {
  if (!slug) return false;
  return (FAMILY_PORTAL_ROLE_SLUGS as readonly string[]).includes(
    slug.trim().toUpperCase(),
  );
}

/** System roles whose module matrix is not editable — always full API module access. */
export const IMMUTABLE_PERMISSION_ROLE_SLUGS = [
  Roles.SUPERADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
] as const;

/** System roles that bypass PermissionsGuard (full module access at API layer). */
export const FULL_MODULE_ACCESS_ROLE_SLUGS = [Roles.SUPERADMIN] as const;

/** Roles allowed as chat participants (must stay in sync with ChatAccessService). */
export const CHAT_PARTICIPANT_ROLE_SLUGS = [
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.DSP,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
] as const;
