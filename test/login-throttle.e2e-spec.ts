/**
 * Login throttle exemption for CI/QA accounts (issue #1258), over HTTP.
 * Real AuthController, AuthThrottlerGuard, ThrottlerModule and LocalStrategy;
 * AuthService / UserService / ActivityLogsService are stubbed, so no database
 * is required.
 *
 * Run: npm run test:e2e -- --testPathPatterns=login-throttle --runInBand --forceExit
 */
import { INestApplication } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { ActivityLogsService } from '../src/modules/activity-logs/activity-logs.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStrategy } from '../src/modules/auth/strategies/local.strategy';
import { UserService } from '../src/modules/user/user.service';

const QA_EMAIL = 'qa+mobile@503cm.com';
const NORMAL_EMAIL = 'jane.doe@example.com';

describe('POST /auth/login throttle exemption for CI/QA accounts (e2e)', () => {
  let app: INestApplication<App>;
  const savedEnv = { ...process.env };

  const authService = {
    validateUser: jest.fn((email: string) =>
      Promise.resolve({
        id: `user-${email}`,
        email,
        isActive: true,
        mustChangePassword: false,
        role: { id: 'role-1', name: 'DSP', slug: 'DSP' },
      }),
    ),
    resolveAuthorizedLoginOrg: jest.fn(() => Promise.resolve('org-1')),
    login: jest.fn(() =>
      Promise.resolve({ user: null, token: 't', refreshToken: 'r' }),
    ),
  };

  beforeEach(async () => {
    // A fresh app per test, so the throttler's in-memory counters start at 0.
    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule,
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
        }),
      ],
      controllers: [AuthController],
      providers: [
        LocalStrategy,
        { provide: AuthService, useValue: authService },
        { provide: UserService, useValue: {} },
        { provide: ActivityLogsService, useValue: { failure: jest.fn() } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    if (app) await app.close();
  });

  const login = (email: string) =>
    request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'Password@123' });

  const loginTimes = async (email: string, times: number) => {
    const statuses: number[] = [];
    for (let i = 0; i < times; i += 1) {
      statuses.push((await login(email)).status);
    }
    return statuses;
  };

  it('lets a CI/QA account sign in 20 times a minute on testing', async () => {
    process.env.APP_ENV = 'testing';
    delete process.env.CI_QA_ACCOUNTS;

    const statuses = await loginTimes(QA_EMAIL, 20);

    expect(statuses).not.toContain(429);
    expect(statuses.every((s) => s >= 200 && s < 300)).toBe(true);
  });

  it('honours an explicit CI_QA_ACCOUNTS allowlist on testing', async () => {
    process.env.APP_ENV = 'testing';
    process.env.CI_QA_ACCOUNTS = 'robot@unitydsp.test';

    const statuses = await loginTimes('robot@unitydsp.test', 15);

    expect(statuses).not.toContain(429);
  });

  it('still throttles a normal account on testing after 10 logins', async () => {
    process.env.APP_ENV = 'testing';
    delete process.env.CI_QA_ACCOUNTS;

    const statuses = await loginTimes(NORMAL_EMAIL, 11);

    expect(statuses.slice(0, 10).every((s) => s >= 200 && s < 300)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('does not exempt CI/QA accounts in production', async () => {
    process.env.APP_ENV = 'production';
    delete process.env.CI_QA_ACCOUNTS;

    const statuses = await loginTimes(QA_EMAIL, 11);

    expect(statuses.slice(0, 10).every((s) => s >= 200 && s < 300)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('does not exempt CI/QA accounts on staging', async () => {
    process.env.APP_ENV = 'staging';
    delete process.env.CI_QA_ACCOUNTS;

    const statuses = await loginTimes(QA_EMAIL, 11);

    expect(statuses[10]).toBe(429);
  });
});
