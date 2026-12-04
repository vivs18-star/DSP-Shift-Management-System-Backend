/** Headers safe to persist on audit log rows (case-insensitive match). */
const ALLOWED_AUDIT_HEADER_NAMES = new Set([
  'accept',
  'accept-language',
  'content-type',
  'host',
  'origin',
  'user-agent',
  'x-request-id',
  'x-correlation-id',
]);

const BLOCKED_AUDIT_HEADER_NAMES = new Set(['authorization', 'cookie']);

/**
 * Path prefixes that must not persist response bodies (and extra-sensitive routes).
 * Developer application credential routes return a one-time API key secret.
 */
const SECRET_AUDIT_PATH_PREFIXES = [
  '/api/auth/',
  '/api/developer-applications/',
  '/api/sandbox/',
];

const SENSITIVE_BODY_KEYS = new Set([
  'password',
  'refreshToken',
  'token',
  'accessToken',
  'apiKey',
  'authorization',
  'newPassword',
  'oldPassword',
  'currentPassword',
  'confirmPassword',
  'resetPassToken',
  'loginOtpToken',
  'otp',
]);

export const AUDIT_ACTOR_USER_SELECT = [
  'actorUser.id',
  'actorUser.firstName',
  'actorUser.lastName',
  'role.slug',
] as const;

const normalizeHeaderName = (name: string): string => name.toLowerCase().trim();

/** Header values are strings or string arrays. Objects are dropped, not stored as "[object Object]". */
const auditHeaderValue = (value: unknown): string | null => {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  if (!Array.isArray(value)) return null;
  const parts = value
    .map((item) => auditHeaderValue(item))
    .filter((item): item is string => item !== null);
  return parts.length > 0 ? parts.join(', ') : null;
};

export const sanitizeAuditHeaders = (
  headers: Record<string, unknown> | undefined | null,
): Record<string, string> => {
  if (!headers || typeof headers !== 'object') {
    return {};
  }

  const sanitized: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = normalizeHeaderName(rawName);
    if (
      BLOCKED_AUDIT_HEADER_NAMES.has(name) ||
      !ALLOWED_AUDIT_HEADER_NAMES.has(name)
    ) {
      continue;
    }
    const value = auditHeaderValue(rawValue);
    if (value === null) {
      continue;
    }
    sanitized[name] = value;
  }
  return sanitized;
};

export const auditPathFromUrl = (url: string): string =>
  url.split('?')[0].toLowerCase();

export const isSecretAuditRoute = (url: string): boolean => {
  const path = auditPathFromUrl(url);
  return SECRET_AUDIT_PATH_PREFIXES.some((prefix) => path.includes(prefix));
};

export const sanitizeAuditRequestBody = (
  body: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null => {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const sanitized: Record<string, unknown> = { ...body };
  for (const key of Object.keys(sanitized)) {
    if (SENSITIVE_BODY_KEYS.has(key)) {
      sanitized[key] = '***';
    }
  }
  return sanitized;
};

export const serializeAuditRequestBody = (
  body: Record<string, unknown> | null | undefined,
): string | undefined => {
  const sanitized = sanitizeAuditRequestBody(body);
  return sanitized ? JSON.stringify(sanitized) : undefined;
};

export const serializeAuditResponseBody = (
  url: string,
  resBody: unknown,
): string | undefined => {
  if (isSecretAuditRoute(url)) {
    return undefined;
  }
  if (resBody === undefined || resBody === null) {
    return undefined;
  }
  return typeof resBody === 'string' ? resBody : JSON.stringify(resBody);
};
