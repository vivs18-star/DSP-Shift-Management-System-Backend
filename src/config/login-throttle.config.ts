/**
 * Login throttle exemption for CI/QA accounts (issue #1258).
 *
 * `POST /api/auth/login` allows 10 sign-ins a minute per client. Automated
 * suites (the mobile app's QA tour and smoke tests, web e2e runs) sign in far
 * more often than that, so on the **testing** environment only, logins for
 * CI/QA accounts skip the login throttle entirely.
 *
 * - The environment is `APP_ENV` (`testing` | `staging` | `production`); when
 *   unset it is derived from `BRANCH_NAME`, which the Docker image always
 *   carries (`testing` → testing, `staging` → staging, `main` → production).
 *   NODE_ENV is `production` on every AWS environment, so it cannot be used.
 * - CI/QA accounts come from `CI_QA_ACCOUNTS`: comma-separated emails, where
 *   `*` matches any run of characters (e.g. `qa+*@503cm.com`). When it is
 *   unset or empty, `DEFAULT_CI_QA_ACCOUNT_PATTERNS` applies.
 */

/** Environments on which CI/QA logins bypass the login throttle. */
export const LOGIN_THROTTLE_EXEMPT_ENVS = ['testing'];

/**
 * Used when CI_QA_ACCOUNTS is unset/empty: the seeded demo users plus common
 * CI/QA address shapes (qa…@, ci+…@, e2e…@, test…@, guardian…@, …+qa@).
 */
export const DEFAULT_CI_QA_ACCOUNT_PATTERNS = [
  'superadmin@503cm.com',
  'admin@503cm.com',
  'dsp@503cm.com',
  'qa@*',
  'qa+*@*',
  'qa.*@*',
  'qa-*@*',
  'qa_*@*',
  'ci@*',
  'ci+*@*',
  'ci.*@*',
  'ci-*@*',
  'ci_*@*',
  'e2e*@*',
  'test*@*',
  'guardian*@*',
  '*+qa@*',
  '*+ci@*',
  '*+e2e@*',
  '*+test@*',
];

const BRANCH_TO_APP_ENV: Record<string, string> = {
  main: 'production',
  staging: 'staging',
  testing: 'testing',
};

/** The deployment environment name (lower-case), or '' when unknown. */
export function resolveAppEnv(env: NodeJS.ProcessEnv = process.env): string {
  const appEnv = (env.APP_ENV ?? '').trim().toLowerCase();
  if (appEnv) return appEnv;
  const branch = (env.BRANCH_NAME ?? '').trim().toLowerCase();
  return BRANCH_TO_APP_ENV[branch] ?? '';
}

const escapeRegex = (value: string) =>
  value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Turns one allowlist entry (`*` wildcard) into an anchored regex. */
function patternToRegex(pattern: string): RegExp {
  const source = pattern.split('*').map(escapeRegex).join('[^\\s,]*');
  return new RegExp(`^${source}$`, 'i');
}

/**
 * Parses CI_QA_ACCOUNTS. Blank entries are dropped and nothing here throws, so
 * a malformed value can never stop the app from booting; unset/empty falls
 * back to the defaults.
 */
export function resolveCiQaAccountPatterns(
  raw: string | undefined = process.env.CI_QA_ACCOUNTS,
): RegExp[] {
  const entries = (typeof raw === 'string' ? raw : '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && entry.replace(/\*/g, '') !== '');
  const list = entries.length > 0 ? entries : DEFAULT_CI_QA_ACCOUNT_PATTERNS;
  return list.map(patternToRegex);
}

/** Whether `email` is a configured CI/QA account (ignores the environment). */
export function isCiQaAccount(
  email: unknown,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (typeof email !== 'string') return false;
  const normalized = email.trim();
  if (!normalized || !normalized.includes('@')) return false;
  return resolveCiQaAccountPatterns(env.CI_QA_ACCOUNTS).some((re) =>
    re.test(normalized),
  );
}

/**
 * True when a login for `email` must skip the login throttle: only on an
 * exempt environment (testing) and only for a CI/QA account.
 */
export function isLoginThrottleExempt(
  email: unknown,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!LOGIN_THROTTLE_EXEMPT_ENVS.includes(resolveAppEnv(env))) return false;
  return isCiQaAccount(email, env);
}
