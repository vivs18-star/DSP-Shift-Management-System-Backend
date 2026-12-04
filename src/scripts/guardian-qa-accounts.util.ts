import * as bcrypt from 'bcrypt';
import { DataSource, EntityManager } from 'typeorm';
import {
  DEFAULT_ORGANIZATION_NAME,
  Roles,
  UserRoleSlugs,
  UserStatus,
} from '@common/constants';
import { resolveAppEnv } from '@config/login-throttle.config';
import { normalizeEmail } from '@helper/commonHelper';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { AuthProvider, User } from '@modules/user/entities/user.entity';

/**
 * Guardian QA accounts (issues #1285, #1307).
 *
 * Guardian's QA tours sign in to the testing environment with logins kept in
 * the GitHub Actions secret GDN_TESTING_QA_ACCOUNTS. The testing deploy hands
 * that secret to the container as GUARDIAN_QA_ACCOUNTS: a JSON array of
 * `{ "email", "password", "name", "role" }`. After migrations,
 * docker-entrypoint.sh runs `dist/scripts/seed-guardian-qa-accounts.js`, which
 * upserts every account with the app's own entities and bcrypt hashing.
 *
 * - Idempotent: matched on the normalised email; an existing user is rewritten
 *   to the values given, a missing one is created.
 * - Refuses to run on production (APP_ENV, or BRANCH_NAME=main).
 * - Never logs a password, nor the raw secret (parse errors do not echo it).
 * - An empty `role` falls back to GUARDIAN_QA_ROLE_BY_EMAIL (role accounts 1-3:
 *   DSP, Care Coordinator, Admin), then to the Admin role.
 * - guardian-qa-test-data.util.ts then seeds the clients and shifts those
 *   roles' screens need.
 */

export interface GuardianQaAccount {
  email: string;
  password: string;
  name: string;
  role: string;
}

export interface GuardianQaAccountResult {
  email: string;
  userId: string;
  action: 'created' | 'updated';
  role: string;
  orgId: string | null;
}

export interface GuardianQaLogger {
  log: (message: string) => void;
  warn: (message: string) => void;
}

/**
 * Role given when an account's `role` is empty or unknown: the organisation
 * administrator, who reaches the app's everyday (admin) screens and sees the
 * organisation's data.
 */
export const DEFAULT_GUARDIAN_QA_ROLE_SLUG = UserRoleSlugs[Roles.ADMIN];

/**
 * Issue #1307: the role each of Guardian's role accounts gets when the secret
 * leaves `role` empty: the front-line DSP first, then the Care Coordinator,
 * then the organisation Admin. Kept in step with qa/roles.json.
 */
export const GUARDIAN_QA_ROLE_BY_EMAIL: Readonly<Record<string, string>> = {
  'guardian-qa-unitydspapi-role1@503cm.com': UserRoleSlugs[Roles.DSP],
  'guardian-qa-unitydspapi-role2@503cm.com':
    UserRoleSlugs[Roles.CARE_COORDINATOR],
  'guardian-qa-unitydspapi-role3@503cm.com': UserRoleSlugs[Roles.ADMIN],
};

/** Role slug used for an account whose `role` is empty or unknown. */
export function defaultQaRoleSlugFor(email: string): string {
  return (
    GUARDIAN_QA_ROLE_BY_EMAIL[normalizeEmail(email)] ??
    DEFAULT_GUARDIAN_QA_ROLE_SLUG
  );
}

const BCRYPT_ROUNDS = 10;

const noopLogger: GuardianQaLogger = {
  log: () => undefined,
  warn: () => undefined,
};

/** True when the environment is production; seeding must never run there. */
export function isProductionEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const appEnv = (env.APP_ENV ?? '').trim().toLowerCase();
  const branch = (env.BRANCH_NAME ?? '').trim().toLowerCase();
  return (
    resolveAppEnv(env) === 'production' ||
    appEnv === 'production' ||
    appEnv === 'prod' ||
    branch === 'main'
  );
}

const asTrimmedString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * Parses GUARDIAN_QA_ACCOUNTS. Throws when the value is not a JSON array; an
 * entry without an email or password is skipped with a warning naming only its
 * position. Error messages never include the raw value (it holds passwords).
 */
export function parseGuardianQaAccounts(
  raw: string | undefined,
  logger: GuardianQaLogger = noopLogger,
): GuardianQaAccount[] {
  const text = (raw ?? '').trim();
  if (!text) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('GUARDIAN_QA_ACCOUNTS is not valid JSON');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('GUARDIAN_QA_ACCOUNTS must be a JSON array');
  }

  const accounts: GuardianQaAccount[] = [];
  const seen = new Set<string>();
  parsed.forEach((entry: unknown, index) => {
    const record =
      entry && typeof entry === 'object'
        ? (entry as Record<string, unknown>)
        : {};
    const email = normalizeEmail(asTrimmedString(record.email));
    const password = typeof record.password === 'string' ? record.password : '';
    if (!email || !email.includes('@') || !password) {
      logger.warn(
        `Skipping GUARDIAN_QA_ACCOUNTS entry #${index + 1}: email and password are required`,
      );
      return;
    }
    if (seen.has(email)) {
      logger.warn(`Skipping duplicate GUARDIAN_QA_ACCOUNTS entry for ${email}`);
      return;
    }
    seen.add(email);
    accounts.push({
      email,
      password,
      name: asTrimmedString(record.name),
      role: asTrimmedString(record.role),
    });
  });
  return accounts;
}

/** Splits "First Last" into the user's first and last name columns. */
export function splitQaName(
  name: string,
  email: string,
): { firstName: string; lastName: string } {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    const local = email.split('@')[0] || 'guardian';
    return { firstName: 'Guardian', lastName: `QA (${local})`.slice(0, 100) };
  }
  if (parts.length === 1) {
    return { firstName: parts[0].slice(0, 100), lastName: 'QA' };
  }
  return {
    firstName: parts[0].slice(0, 100),
    lastName: parts.slice(1).join(' ').slice(0, 100),
  };
}

const roleKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/**
 * Finds the role named by `requested` (slug or display name, any case). An
 * empty or unknown name falls back to `fallbackSlug` (the admin by default).
 */
export function resolveQaRole(
  roles: Role[],
  requested: string,
  logger: GuardianQaLogger = noopLogger,
  fallbackSlug: string = DEFAULT_GUARDIAN_QA_ROLE_SLUG,
): Role {
  const defaultRole =
    roles.find((role) => role.slug === fallbackSlug) ??
    roles.find((role) => role.slug === DEFAULT_GUARDIAN_QA_ROLE_SLUG);
  if (!defaultRole) {
    throw new Error(
      `Role ${fallbackSlug} not found; run migrations and the role seeder first`,
    );
  }
  if (!requested) return defaultRole;

  const key = roleKey(requested);
  const match = roles.find(
    (role) => roleKey(role.slug) === key || roleKey(role.name) === key,
  );
  if (!match) {
    logger.warn(`Unknown QA role "${requested}"; using ${defaultRole.slug}`);
    return defaultRole;
  }
  return match;
}

async function resolveQaOrganization(
  manager: EntityManager,
): Promise<Organization | null> {
  const repository = manager.getRepository(Organization);
  const defaultOrg = await repository.findOne({
    where: { name: DEFAULT_ORGANIZATION_NAME },
  });
  if (defaultOrg) return defaultOrg;
  const [first] = await repository.find({
    order: { createdAt: 'ASC' },
    take: 1,
  });
  return first ?? null;
}

/**
 * Upserts every account in one transaction. Refuses to run on production.
 */
export async function seedGuardianQaAccounts(
  dataSource: DataSource,
  accounts: GuardianQaAccount[],
  options: { env?: NodeJS.ProcessEnv; logger?: GuardianQaLogger } = {},
): Promise<GuardianQaAccountResult[]> {
  const env = options.env ?? process.env;
  const logger = options.logger ?? noopLogger;

  if (isProductionEnvironment(env)) {
    throw new Error(
      'Refusing to seed Guardian QA accounts on the production environment',
    );
  }
  if (accounts.length === 0) return [];

  return dataSource.transaction(async (manager) => {
    const roles = await manager.getRepository(Role).find();
    const organization = await resolveQaOrganization(manager);
    if (!organization) {
      logger.warn(
        'No organization exists; QA accounts are created without a membership',
      );
    }

    const userRepository = manager.getRepository(User);
    const orgUserRepository = manager.getRepository(OrgUser);
    const results: GuardianQaAccountResult[] = [];
    const now = new Date();

    for (const account of accounts) {
      const role = resolveQaRole(
        roles,
        account.role,
        logger,
        defaultQaRoleSlugFor(account.email),
      );
      const { firstName, lastName } = splitQaName(account.name, account.email);
      const passwordHash = await bcrypt.hash(account.password, BCRYPT_ROUNDS);

      const existing = await userRepository.findOne({
        where: { email: account.email },
      });

      const signInReady: Partial<User> = {
        firstName,
        lastName,
        roleId: role.id,
        password: passwordHash,
        status: UserStatus.ACTIVE,
        authProvider: AuthProvider.EMAIL,
        mustChangePassword: false,
        twoFactorEnabled: false,
        loginOtpToken: null,
        resetPassToken: null,
        loginOtpFailedAttempts: 0,
        loginOtpLockUntil: null,
        resetOtpFailedAttempts: 0,
        resetOtpLockUntil: null,
      };

      let userId: string;
      let action: GuardianQaAccountResult['action'];
      if (existing) {
        await userRepository.update(existing.id, {
          ...signInReady,
          activatedAt: existing.activatedAt ?? now,
          welcomePreferencesCompletedAt:
            existing.welcomePreferencesCompletedAt ?? now,
        });
        userId = existing.id;
        action = 'updated';
      } else {
        const created = await userRepository.save(
          userRepository.create({
            ...signInReady,
            email: account.email,
            phone: '',
            activatedAt: now,
            welcomePreferencesCompletedAt: now,
          }),
        );
        userId = created.id;
        action = 'created';
      }

      if (organization) {
        const membership = await orgUserRepository.findOne({
          where: { userId, orgId: organization.id },
        });
        if (!membership) {
          await orgUserRepository.save(
            orgUserRepository.create({ userId, orgId: organization.id }),
          );
        }
      }

      logger.log(
        `${action === 'created' ? 'Created' : 'Updated'} QA account ${account.email} (role ${role.slug}${organization ? `, org ${organization.name}` : ''})`,
      );
      results.push({
        email: account.email,
        userId,
        action,
        role: role.slug,
        orgId: organization?.id ?? null,
      });
    }

    return results;
  });
}
