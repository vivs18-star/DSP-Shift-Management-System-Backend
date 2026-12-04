import * as bcrypt from 'bcrypt';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { UserStatus } from '@common/constants';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  defaultQaRoleSlugFor,
  GUARDIAN_QA_ROLE_BY_EMAIL,
  GuardianQaLogger,
  isProductionEnvironment,
  parseGuardianQaAccounts,
  resolveQaRole,
  seedGuardianQaAccounts,
  splitQaName,
} from './guardian-qa-accounts.util';

const ROLES = [
  { id: 'role-admin', slug: 'ADMIN', name: 'Admin' },
  { id: 'role-dsp', slug: 'DSP', name: 'DSP' },
  {
    id: 'role-cc',
    slug: 'CARE_COORDINATOR',
    name: 'Care Coordinator',
  },
] as Role[];

const ORG = { id: 'org-1', name: 'Default Organization' } as Organization;

const TESTING_ENV = { BRANCH_NAME: 'testing' } as NodeJS.ProcessEnv;

/** In-memory stand-in for the TypeORM DataSource the seeder uses. */
function createFakeDataSource() {
  const users: Array<Partial<User> & { id: string }> = [];
  const orgUsers: Array<{ userId: string; orgId: string }> = [];
  let nextId = 1;

  const matches = (row: Record<string, any>, where: Record<string, any>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);

  const repositories = new Map<unknown, unknown>([
    [Role, { find: async () => ROLES }],
    [
      Organization,
      {
        findOne: async ({ where }) => (where.name === ORG.name ? ORG : null),
        find: async () => [ORG],
      },
    ],
    [
      User,
      {
        findOne: async ({ where }) =>
          users.find((user) => matches(user, where)) ?? null,
        create: (data: Partial<User>) => ({ ...data }),
        save: async (data: Partial<User>) => {
          const row = { ...data, id: `user-${nextId++}` };
          users.push(row);
          return row;
        },
        update: async (id: string, data: Partial<User>) => {
          const row = users.find((user) => user.id === id);
          if (row) Object.assign(row, data);
        },
      },
    ],
    [
      OrgUser,
      {
        findOne: async ({ where }) =>
          orgUsers.find((link) => matches(link, where)) ?? null,
        create: (data: { userId: string; orgId: string }) => ({ ...data }),
        save: async (data: { userId: string; orgId: string }) => {
          orgUsers.push(data);
          return data;
        },
      },
    ],
  ]);

  const manager = { getRepository: (entity: unknown) => repositories.get(entity) };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  } as unknown as DataSource;

  return { dataSource, users, orgUsers };
}

function recordingLogger() {
  const lines: string[] = [];
  const logger: GuardianQaLogger = {
    log: (message) => lines.push(message),
    warn: (message) => lines.push(message),
  };
  return { lines, logger };
}

describe('Guardian QA accounts (#1285, #1307)', () => {
  const FORGE = {
    email: 'guardian-qa-unitydspapi-forge@503cm.com',
    password: 'Sup3r-Secret-QA-Pass!',
    name: 'Guardian Forge',
    role: '',
  };

  describe('parseGuardianQaAccounts', () => {
    it('parses the JSON array and normalises emails', () => {
      const accounts = parseGuardianQaAccounts(
        JSON.stringify([{ ...FORGE, email: '  Guardian-QA@503cm.com ' }]),
      );
      expect(accounts).toEqual([
        {
          email: 'guardian-qa@503cm.com',
          password: FORGE.password,
          name: FORGE.name,
          role: '',
        },
      ]);
    });

    it('returns nothing for an empty value', () => {
      expect(parseGuardianQaAccounts(undefined)).toEqual([]);
      expect(parseGuardianQaAccounts('  ')).toEqual([]);
    });

    it('rejects non-arrays without echoing the secret', () => {
      expect(() => parseGuardianQaAccounts('{"password":"leak"}')).toThrow(
        'GUARDIAN_QA_ACCOUNTS must be a JSON array',
      );
      try {
        parseGuardianQaAccounts('[{"password":"leak"');
      } catch (error) {
        expect((error as Error).message).not.toContain('leak');
      }
    });

    it('skips entries without an email or password, and duplicates', () => {
      const { lines, logger } = recordingLogger();
      const accounts = parseGuardianQaAccounts(
        JSON.stringify([
          { email: 'a@503cm.com', password: 'secret-one' },
          { email: 'A@503cm.com', password: 'secret-two' },
          { email: '', password: 'secret-three' },
          { email: 'b@503cm.com' },
        ]),
        logger,
      );
      expect(accounts.map((a) => a.email)).toEqual(['a@503cm.com']);
      expect(lines.join('\n')).not.toMatch(/secret-/);
    });
  });

  describe('isProductionEnvironment', () => {
    it('detects production from APP_ENV or BRANCH_NAME', () => {
      expect(isProductionEnvironment({ APP_ENV: 'production' })).toBe(true);
      expect(isProductionEnvironment({ BRANCH_NAME: 'main' })).toBe(true);
      expect(
        isProductionEnvironment({ APP_ENV: 'testing', BRANCH_NAME: 'main' }),
      ).toBe(true);
      expect(isProductionEnvironment({ BRANCH_NAME: 'testing' })).toBe(false);
      expect(isProductionEnvironment({ BRANCH_NAME: 'staging' })).toBe(false);
    });
  });

  describe('resolveQaRole', () => {
    it('defaults to the admin role when empty or unknown', () => {
      expect(resolveQaRole(ROLES, '').slug).toBe('ADMIN');
      expect(resolveQaRole(ROLES, 'wizard').slug).toBe('ADMIN');
    });

    it('uses the given fallback for an empty or unknown role', () => {
      expect(resolveQaRole(ROLES, '', undefined, 'DSP').slug).toBe('DSP');
      expect(resolveQaRole(ROLES, 'wizard', undefined, 'DSP').slug).toBe(
        'DSP',
      );
      expect(defaultQaRoleSlugFor('Guardian-QA-UnityDspAPI-Role2@503cm.com')).toBe(
        'CARE_COORDINATOR',
      );
      expect(defaultQaRoleSlugFor('someone@503cm.com')).toBe('ADMIN');
    });

    it('matches a role by slug or display name', () => {
      expect(resolveQaRole(ROLES, 'dsp').slug).toBe('DSP');
      expect(resolveQaRole(ROLES, 'Care Coordinator').slug).toBe(
        'CARE_COORDINATOR',
      );
    });
  });

  it('splits names into first and last name', () => {
    expect(splitQaName('Guardian Forge QA', 'x@y.z')).toEqual({
      firstName: 'Guardian',
      lastName: 'Forge QA',
    });
    expect(splitQaName('', 'forge@y.z')).toEqual({
      firstName: 'Guardian',
      lastName: 'QA (forge)',
    });
  });

  describe('qa/roles.json', () => {
    it('names each role account with the role the seed gives it', () => {
      const file = path.join(__dirname, '..', '..', 'qa', 'roles.json');
      const entries = JSON.parse(fs.readFileSync(file, 'utf8')) as Array<{
        email: string;
        role: string;
        reaches: string[];
        password?: unknown;
      }>;
      expect(entries.map((entry) => entry.email)).toEqual(
        Object.keys(GUARDIAN_QA_ROLE_BY_EMAIL),
      );
      for (const entry of entries) {
        expect(entry.role).toBe(GUARDIAN_QA_ROLE_BY_EMAIL[entry.email]);
        expect(entry.reaches.length).toBeGreaterThan(0);
        expect(entry.reaches.every((route) => route.startsWith('/'))).toBe(
          true,
        );
        expect(entry).not.toHaveProperty('password');
      }
    });
  });

  describe('seedGuardianQaAccounts', () => {
    it('creates a sign-in ready user in the default organization', async () => {
      const { dataSource, users, orgUsers } = createFakeDataSource();
      const { lines, logger } = recordingLogger();

      const results = await seedGuardianQaAccounts(dataSource, [FORGE], {
        env: TESTING_ENV,
        logger,
      });

      expect(results).toEqual([
        {
          email: FORGE.email,
          userId: users[0].id,
          action: 'created',
          role: 'ADMIN',
          orgId: ORG.id,
        },
      ]);
      expect(users).toHaveLength(1);
      const [user] = users;
      expect(user.email).toBe(FORGE.email);
      expect(user.roleId).toBe('role-admin');
      expect(user.status).toBe(UserStatus.ACTIVE);
      expect(user.mustChangePassword).toBe(false);
      expect(user.twoFactorEnabled).toBe(false);
      expect(user.activatedAt).toBeInstanceOf(Date);
      expect(user.password).not.toBe(FORGE.password);
      await expect(bcrypt.compare(FORGE.password, user.password!)).resolves.toBe(
        true,
      );
      expect(orgUsers).toEqual([{ userId: user.id, orgId: ORG.id }]);
      expect(lines.join('\n')).not.toContain(FORGE.password);
    });

    it('is idempotent and rewrites an existing account', async () => {
      const { dataSource, users, orgUsers } = createFakeDataSource();
      await seedGuardianQaAccounts(dataSource, [FORGE], { env: TESTING_ENV });

      // Someone locks the account down between deploys.
      Object.assign(users[0], {
        status: UserStatus.INACTIVE,
        mustChangePassword: true,
        twoFactorEnabled: true,
      });

      const results = await seedGuardianQaAccounts(
        dataSource,
        [{ ...FORGE, password: 'Rotated-QA-Pass-2', role: 'DSP' }],
        { env: TESTING_ENV },
      );

      expect(results[0].action).toBe('updated');
      expect(users).toHaveLength(1);
      expect(orgUsers).toHaveLength(1);
      const [user] = users;
      expect(user.status).toBe(UserStatus.ACTIVE);
      expect(user.mustChangePassword).toBe(false);
      expect(user.twoFactorEnabled).toBe(false);
      expect(user.roleId).toBe('role-dsp');
      await expect(
        bcrypt.compare('Rotated-QA-Pass-2', user.password!),
      ).resolves.toBe(true);
    });

    it('gives the three role accounts the DSP, Care Coordinator and Admin roles', async () => {
      const { dataSource, users } = createFakeDataSource();
      const accounts = [1, 2, 3].map((n) => ({
        email: `guardian-qa-unitydspapi-role${n}@503cm.com`,
        password: `Role-${n}-Secret-Pass`,
        name: `Guardian Role ${n}`,
        role: '',
      }));

      const results = await seedGuardianQaAccounts(dataSource, accounts, {
        env: TESTING_ENV,
      });

      expect(results.map((r) => r.role)).toEqual([
        'DSP',
        'CARE_COORDINATOR',
        'ADMIN',
      ]);
      expect(users.map((u) => u.roleId)).toEqual([
        'role-dsp',
        'role-cc',
        'role-admin',
      ]);
      expect(results.every((r) => r.userId && r.orgId === ORG.id)).toBe(true);
    });

    it('lets an explicit role in the secret win over the email default', async () => {
      const { dataSource } = createFakeDataSource();
      const results = await seedGuardianQaAccounts(
        dataSource,
        [
          {
            email: 'guardian-qa-unitydspapi-role1@503cm.com',
            password: 'Role-1-Secret-Pass',
            name: '',
            role: 'Admin',
          },
        ],
        { env: TESTING_ENV },
      );
      expect(results[0].role).toBe('ADMIN');
    });

    it('refuses to run on production', async () => {
      const { dataSource, users } = createFakeDataSource();
      await expect(
        seedGuardianQaAccounts(dataSource, [FORGE], {
          env: { BRANCH_NAME: 'main' },
        }),
      ).rejects.toThrow(/production/);
      await expect(
        seedGuardianQaAccounts(dataSource, [FORGE], {
          env: { APP_ENV: 'production', BRANCH_NAME: 'testing' },
        }),
      ).rejects.toThrow(/production/);
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(users).toHaveLength(0);
    });
  });
});
