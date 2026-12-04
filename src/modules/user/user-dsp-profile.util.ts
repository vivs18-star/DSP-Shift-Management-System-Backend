import { BadRequestException } from '@nestjs/common';
import { Roles } from '@common/constants';

const ALLOWED_GENDERS = new Set(['MALE', 'FEMALE', 'OTHER']);

export function isDspRoleSlug(roleSlug: string | undefined | null): boolean {
  return roleSlug?.trim().toUpperCase() === Roles.DSP;
}

/** Persist gender / DOB only for DSP; omit fields for other roles on write. */
export function resolveDspProfileFieldsForWrite(
  roleSlug: string | undefined | null,
  input: { gender?: string | null; dateOfBirth?: string | null },
): { gender?: string | null; dateOfBirth?: string | null } {
  if (!isDspRoleSlug(roleSlug)) {
    return {};
  }
  const rawGender = input.gender?.trim().toUpperCase();
  const gender = rawGender && ALLOWED_GENDERS.has(rawGender) ? rawGender : null;
  const dateOfBirth = input.dateOfBirth?.trim() || null;
  return { gender, dateOfBirth };
}

/**
 * Address / DSP demographics validation runs on user create and when an update
 * patch edits profile location or demographics (or role). Auth-only patches
 * (e.g. forgot-password resetPassToken) must not fail on legacy empty fields.
 */
export function shouldValidateUserProfileCompleteness(
  patch: Record<string, unknown>,
): boolean {
  if (patch.role !== undefined) {
    return true;
  }
  if (patch.gender !== undefined || patch.dateOfBirth !== undefined) {
    return true;
  }
  const locationKeys = [
    'address',
    'city',
    'zipCode',
    'state',
    'county',
    'stateCounties',
  ] as const;
  return locationKeys.some((key) => patch[key] !== undefined);
}

/** DSP Management filters use gender and age — both must be set for DSP users. */
export function assertDspDemographicsRequired(
  roleSlug: string | undefined | null,
  input: { gender?: string | null; dateOfBirth?: string | null },
): void {
  if (!isDspRoleSlug(roleSlug)) {
    return;
  }
  const resolved = resolveDspProfileFieldsForWrite(roleSlug, input);
  if (!resolved.gender) {
    throw new BadRequestException('Gender is required for DSP users');
  }
  if (!resolved.dateOfBirth) {
    throw new BadRequestException('Date of birth is required for DSP users');
  }
}

/** When a user is no longer a DSP, clear demographics. */
export function dspProfileFieldsToClearOnRoleChange(
  previousRoleSlug: string | undefined | null,
  nextRoleSlug: string | undefined | null,
): { gender: null; dateOfBirth: null } | Record<string, never> {
  if (isDspRoleSlug(previousRoleSlug) && !isDspRoleSlug(nextRoleSlug)) {
    return { gender: null, dateOfBirth: null };
  }
  return {};
}
