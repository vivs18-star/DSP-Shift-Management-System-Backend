import { isUnityAdminClientName } from '@modules/patient/unity-admin-client';

export const ADMIN_SHIFT_LOG = {
  ADMIN_START: 'ADMIN_START',
  ADMIN_END: 'ADMIN_END',
} as const;

export function hasAdminTime(options: {
  isAdminOnly?: boolean | null;
  intervalTypes?: Array<string | undefined | null>;
  shiftLogStatuses?: Array<string | undefined | null>;
}): boolean {
  if (options.isAdminOnly) return true;
  if (options.intervalTypes?.some((type) => type === 'ADMIN')) return true;
  return Boolean(
    options.shiftLogStatuses?.some(
      (status) =>
        status === ADMIN_SHIFT_LOG.ADMIN_START ||
        status === ADMIN_SHIFT_LOG.ADMIN_END,
    ),
  );
}

export function isAdminTimeReasonMissing(reason: unknown): boolean {
  return typeof reason !== 'string' || reason.trim().length === 0;
}

/**
 * A shift is Admin Time (paid via payroll, never billed through eXPRES and
 * never charged against client hours) when the device flags it, or when it
 * is clocked against the system "Unity Admin" client.
 */
export function resolveIsAdminOnly(options: {
  requested?: boolean | string | null;
  client?: { firstName?: string | null; lastName?: string | null } | null;
}): boolean {
  if (options.requested === true || options.requested === 'true') return true;
  if (!options.client) return false;
  return isUnityAdminClientName(
    options.client.firstName,
    options.client.lastName,
  );
}
