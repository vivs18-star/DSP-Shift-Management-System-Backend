export const DEFAULT_LOOKUP_LIMIT = 15;
export const MAX_LOOKUP_LIMIT = 50;

export const clampLimit = (value: unknown, fallback = DEFAULT_LOOKUP_LIMIT): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), MAX_LOOKUP_LIMIT);
};

export const str = (value: unknown, fallback = ''): string =>
  value == null ? fallback : String(value);

export const displayName = (
  firstName?: string | null,
  lastName?: string | null,
): string => `${firstName ?? ''} ${lastName ?? ''}`.trim() || 'Unknown';

/** Never send a recoverable email to the model. Admin UI also should not need it. */
export const maskEmail = (_email?: string | null): string | null => null;

const SENSITIVE_TOOL_KEYS = new Set([
  'address',
  'email',
  'phone',
  'phoneNumber',
  'phone_number',
  'notes',
  'details',
  'user_email',
  'userEmail',
  'userName',
  'user_name',
  'ssn',
  'dateOfBirth',
  'dob',
  'mrn',
]);

export const stripSensitiveToolFields = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveToolFields(item));
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_TOOL_KEYS.has(key)) continue;
      output[key] = stripSensitiveToolFields(nested);
    }
    return output;
  }
  return value;
};
