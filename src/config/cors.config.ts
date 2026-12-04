/**
 * MED-SEC-03: one place that decides which browser origins may call the API
 * with credentials, shared by HTTP CORS (main.ts) and the notification socket.
 *
 * - FRONTEND_BASE_URL is a comma-separated allowlist of web origins;
 *   CORS_ORIGINS (comma-separated) adds more, and the deployment's own web
 *   origins (ENVIRONMENT_WEB_ORIGINS, e.g. https://testing.unitydsp.com on
 *   testing) are always allowed.
 * - In production the allowlist must not be empty: startup fails instead of
 *   falling back to a permissive policy.
 * - The Capacitor / Ionic shells load from fixed WebView origins that a web
 *   page cannot claim, so they stay allowed everywhere. Plain
 *   `http://localhost` (local dev servers) is allowed only outside production.
 */

import { resolveAppEnv } from './login-throttle.config';

/** WebView origins of the native shells (iOS Capacitor/Ionic, Android Capacitor). */
export const NATIVE_APP_ORIGINS = [
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
] as const;

/** Local development origins, never allowed in production. */
export const DEV_ONLY_ORIGINS = ['http://localhost'] as const;

/**
 * Web origins each deployment always serves the frontend from (issue #1276).
 * They mirror the frontend's VITE_APP_BASE_URL per branch (CloudFront
 * distribution plus the custom domains), so a task definition whose
 * FRONTEND_BASE_URL lists only one of them (e.g. only the CloudFront URL)
 * does not block the others' preflights. The environment comes from APP_ENV,
 * or BRANCH_NAME when APP_ENV is unset (see resolveAppEnv).
 */
export const ENVIRONMENT_WEB_ORIGINS: Record<string, readonly string[]> = {
  testing: [
    'https://testing.unitydsp.com',
    'https://testing.unitydsp.org',
    'https://d28h7ywkjusbqt.cloudfront.net',
  ],
  staging: [
    'https://staging.unitydsp.com',
    'https://staging.unitydsp.org',
    'https://d3s4ohzrv3rgmb.cloudfront.net',
  ],
  production: [
    'https://unitydsp.com',
    'https://unitydsp.org',
    'https://d3laadpdxt5j5.cloudfront.net',
  ],
};

/** How long browsers may cache a preflight answer (seconds). */
export const CORS_MAX_AGE_SECONDS = 600;

/**
 * Request headers the web and mobile apps send. Sentry's browser SDK adds
 * `sentry-trace` and `baggage` to API calls. CORS_ALLOWED_HEADERS (comma
 * separated) adds more without a code change.
 */
export const DEFAULT_CORS_ALLOWED_HEADERS = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Language',
  'Content-Type',
  'If-None-Match',
  'Pragma',
  'X-Requested-With',
  'X-App-Version',
  'X-App-Platform',
  'X-Request-ID',
  'X-Correlation-ID',
  'X-Timezone',
  'Idempotency-Key',
  'sentry-trace',
  'baggage',
] as const;

export const CORS_EXPOSED_HEADERS = [
  'X-App-Version',
  'Content-Disposition',
  'Content-Type',
  'X-Billing-Excluded-Count',
];

export const CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

const normalizeOrigin = (origin: string): string =>
  origin.trim().replace(/\/+$/, '');

const splitList = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

export function isProductionEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
}

/** Full list of origins allowed to send credentialed requests. */
export function resolveAllowedOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const frontendOrigins = splitList(env.FRONTEND_BASE_URL)
    .map(normalizeOrigin)
    .filter(Boolean);
  const production = isProductionEnv(env);

  if (production && frontendOrigins.length === 0) {
    throw new Error(
      'FATAL: FRONTEND_BASE_URL is empty. Production refuses to start without a CORS allowlist.',
    );
  }

  const configured = [
    ...frontendOrigins,
    // Extra web origins without touching FRONTEND_BASE_URL (used for links).
    ...splitList(env.CORS_ORIGINS),
    ...(ENVIRONMENT_WEB_ORIGINS[resolveAppEnv(env)] ?? []),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  const origins = [
    ...configured,
    ...NATIVE_APP_ORIGINS,
    // Extra native shell origins, e.g. a custom Capacitor `server.hostname`.
    ...splitList(env.MOBILE_APP_ORIGINS).map(normalizeOrigin).filter(Boolean),
    ...(production ? [] : DEV_ONLY_ORIGINS),
  ];
  return [...new Set(origins)];
}

/**
 * True when a browser origin may connect. Outside production, any localhost
 * port is allowed for local development servers (e.g. http://localhost:5173).
 * An absent origin (native HTTP clients, server-to-server) is not a browser
 * cross-origin request, so it is allowed; authentication still applies.
 */
export function isOriginAllowed(
  origin: string | undefined | null,
  env: NodeJS.ProcessEnv = process.env,
  allowedOrigins?: string[],
): boolean {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  const allowed = allowedOrigins ?? resolveAllowedOrigins(env);
  if (allowed.includes(normalized)) return true;
  if (!isProductionEnv(env)) {
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized);
  }
  return false;
}

export function resolveAllowedHeaders(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return [
    ...new Set([
      ...DEFAULT_CORS_ALLOWED_HEADERS,
      ...splitList(env.CORS_ALLOWED_HEADERS),
    ]),
  ];
}

type OriginCallback = (err: Error | null, allow?: boolean) => void;

/** Options for `app.enableCors` (and the Socket.IO `cors` option). */
export function buildCorsOptions(env: NodeJS.ProcessEnv = process.env) {
  const allowed = resolveAllowedOrigins(env);
  return {
    origin: (origin: string | undefined, callback: OriginCallback) => {
      callback(null, isOriginAllowed(origin, env, allowed));
    },
    methods: CORS_METHODS,
    allowedHeaders: resolveAllowedHeaders(env),
    exposedHeaders: CORS_EXPOSED_HEADERS,
    credentials: true,
    maxAge: CORS_MAX_AGE_SECONDS,
    // Answer preflights here (204) instead of passing them to the routes.
    preflightContinue: false,
    optionsSuccessStatus: 204,
  };
}
