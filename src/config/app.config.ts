import { parseInt } from '@common/utils';
import { resolveStorageConfig } from '@shared/storage/storage-config';
import { resolveClientDocumentAiConfig } from './ai.config';

/**
 * FRONTEND_BASE_URL may be comma-separated for CORS (e.g.
 * "https://cf.example.com,https://staging.unitydsp.org").
 *
 * For email links we want the URL to match the domain the admin was
 * browsing. `resolveEmailBaseUrl` accepts the request's `Origin` header,
 * validates it against the allowlist, and falls back to the first entry.
 */
export function resolveEmailBaseUrl(requestOrigin?: string): string {
  const raw = process.env.FRONTEND_BASE_URL ?? '';
  const allowed = raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (requestOrigin) {
    const normalized = requestOrigin.trim().replace(/\/+$/, '');
    if (allowed.includes(normalized)) {
      return normalized;
    }
  }

  return allowed[0] ?? '';
}

/** Shorthand when no request origin is available — returns the first entry. */
export function primaryFrontendUrl(): string {
  return resolveEmailBaseUrl();
}

/**
 * WebView origins used by the Capacitor/Ionic iOS and Android shells.
 * iOS serves the bundled app from `capacitor://localhost` (or `ionic://localhost`),
 * Android from `https://localhost` (or `http://localhost` with cleartext).
 */
export const DEFAULT_NATIVE_APP_ORIGINS = [
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
];

const splitOrigins = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

/**
 * CORS allowlist: FRONTEND_BASE_URL (comma-separated) plus the native shell
 * origins and any extra MOBILE_APP_ORIGINS (comma-separated, e.g. a custom
 * Capacitor `server.hostname`). Returns `'*'` when FRONTEND_BASE_URL is unset
 * (local development), matching the previous behavior.
 */
export function resolveCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] | '*' {
  const allowedOrigins = splitOrigins(env.FRONTEND_BASE_URL);
  if (allowedOrigins.length === 0) {
    return '*';
  }
  const origins = [
    ...allowedOrigins,
    ...DEFAULT_NATIVE_APP_ORIGINS,
    ...splitOrigins(env.MOBILE_APP_ORIGINS),
  ];
  return Array.from(new Set(origins));
}

export const DEFAULT_PRIVACY_POLICY_URL = 'https://unitydsp.com/privacy';

/**
 * Public privacy policy address shown on sign-in, set-password and Profile
 * Settings (Apple App Store requirement). Only absolute http(s) URLs are
 * accepted; anything else falls back to the default.
 */
export function resolvePrivacyPolicyUrl(
  raw: string | undefined = process.env.PRIVACY_POLICY_URL,
): string {
  const value = raw?.trim();
  if (value && /^https?:\/\/\S+$/i.test(value)) {
    return value;
  }
  return DEFAULT_PRIVACY_POLICY_URL;
}

export const configStore = () => ({
  port: parseInt(process.env.PORT) || 3000,
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'password',
    name: process.env.DB_NAME || 'app_db',
  },
  jwt: {
    jwtSecret: process.env.JWT_SECRET || 'defaultSecretKey',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
  },
  secretKey: process.env.SECRET_KEY || '',
  frontendUrl: process.env.FRONTEND_BASE_URL || '',
  backendUrl: process.env.BACKEND_URL || '',
  privacyPolicyUrl: resolvePrivacyPolicyUrl(),
  mail: {
    host: process.env.SMTP_HOST || 'smtp.example.com',
    port: parseInt(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || 'mail',
    password: process.env.SMTP_PASSWORD || 'password',
    from: process.env.SMTP_FROM || 'mail',
  },
  logs_dir: process.env.LOG_DIR || 'logs',
  node_env: process.env.NODE_ENV || '',
  shiftSummary: {
    url: process.env.SHIFT_SUMMARY_URL || '',
    baseUrl: process.env.SHIFT_SUMMARY_URL || 'http://localhost:8000',
    apiKey: process.env.SHIFT_SUMMARY_API_KEY || '',
    requireOrgId: process.env.SHIFT_SUMMARY_REQUIRE_ORG_ID === 'true',
    timeoutMs: parseInt(process.env.SHIFT_SUMMARY_TIMEOUT_MS) || 30000,
    autoGenerate: process.env.AI_ASSIST_AUTO_GENERATE !== 'false',
  },
  aiPrincipal: {
    signingKey: process.env.AI_SERVER_PRINCIPAL_SIGNING_KEY || '',
    ttlSeconds: parseInt(process.env.AI_SERVER_PRINCIPAL_TTL_SECONDS) || 120,
  },
  clientDocumentAi: resolveClientDocumentAiConfig(),
  storage: resolveStorageConfig(),
  offline: {
    /** Device lifetime of the mobile offline bundle; clamped in OfflineService. */
    bundleTtlSeconds: process.env.OFFLINE_BUNDLE_TTL_SECONDS || '',
  },
  googlePlaces: {
    apiKey: process.env.GOOGLE_TRANSLATE_API_KEY || '',
  },
  documentValidation: {
    botLookbackDays:
      parseInt(process.env.DOCUMENT_VALIDATION_BOT_LOOKBACK_DAYS) || 7,
    aiSampleSize:
      parseInt(process.env.DOCUMENT_VALIDATION_AI_SAMPLE_SIZE) || 50,
    ai: {
      apiKey: process.env.DOCUMENT_VALIDATION_AI_API_KEY || '',
      baseUrl:
        process.env.DOCUMENT_VALIDATION_AI_BASE_URL ||
        'https://api.openai.com/v1',
      model: process.env.DOCUMENT_VALIDATION_AI_MODEL || 'gpt-4o-mini',
      timeoutMs:
        parseInt(process.env.DOCUMENT_VALIDATION_AI_TIMEOUT_MS) || 30000,
    },
  },
});
