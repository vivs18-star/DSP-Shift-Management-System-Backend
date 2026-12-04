import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  DEFAULT_CI_QA_ACCOUNT_PATTERNS,
  isCiQaAccount,
  isLoginThrottleExempt,
  resolveAppEnv,
  resolveCiQaAccountPatterns,
} from '@config/login-throttle.config';
import {
  AuthThrottlerGuard,
  CiQaLoginThrottleExempt,
} from '@common/guards/auth-throttler.guard';

describe('login throttle config', () => {
  describe('resolveAppEnv', () => {
    it('prefers APP_ENV', () => {
      expect(resolveAppEnv({ APP_ENV: 'Testing', BRANCH_NAME: 'main' })).toBe(
        'testing',
      );
    });

    it('falls back to BRANCH_NAME', () => {
      expect(resolveAppEnv({ BRANCH_NAME: 'testing' })).toBe('testing');
      expect(resolveAppEnv({ BRANCH_NAME: 'staging' })).toBe('staging');
      expect(resolveAppEnv({ BRANCH_NAME: 'main' })).toBe('production');
      expect(resolveAppEnv({})).toBe('');
    });
  });

  describe('CI_QA_ACCOUNTS', () => {
    it('treats a listed email as exempt and an unlisted one as not', () => {
      const env = { CI_QA_ACCOUNTS: 'robot@unitydsp.test, qa+*@503cm.com' };
      expect(isCiQaAccount('robot@unitydsp.test', env)).toBe(true);
      expect(isCiQaAccount('ROBOT@unitydsp.test', env)).toBe(true);
      expect(isCiQaAccount('qa+ios@503cm.com', env)).toBe(true);
      expect(isCiQaAccount('jane@unitydsp.test', env)).toBe(false);
      // An explicit list replaces the defaults.
      expect(isCiQaAccount('dsp@503cm.com', env)).toBe(false);
    });

    it('uses the defaults when unset, empty or only separators', () => {
      for (const raw of [undefined, '', '  ', ',,', ' , * ,']) {
        expect(resolveCiQaAccountPatterns(raw)).toHaveLength(
          DEFAULT_CI_QA_ACCOUNT_PATTERNS.length,
        );
      }
      expect(isCiQaAccount('dsp@503cm.com', {})).toBe(true);
      expect(isCiQaAccount('qa+mobile@503cm.com', {})).toBe(true);
      expect(isCiQaAccount('jane.doe@example.com', {})).toBe(false);
    });

    it('does not crash on odd values or regex characters', () => {
      expect(() =>
        resolveCiQaAccountPatterns('(([[bad@x.com, a+b@x.com'),
      ).not.toThrow();
      const env = { CI_QA_ACCOUNTS: '(([[bad@x.com, a+b@x.com' };
      expect(isCiQaAccount('(([[bad@x.com', env)).toBe(true);
      expect(isCiQaAccount('aab@x.com', env)).toBe(false);
      expect(isCiQaAccount(undefined, env)).toBe(false);
      expect(isCiQaAccount(42, env)).toBe(false);
      expect(isCiQaAccount('no-at-sign', env)).toBe(false);
    });
  });

  describe('isLoginThrottleExempt', () => {
    it('exempts CI/QA accounts only on testing', () => {
      expect(isLoginThrottleExempt('dsp@503cm.com', { APP_ENV: 'testing' })).toBe(
        true,
      );
      expect(
        isLoginThrottleExempt('dsp@503cm.com', { BRANCH_NAME: 'testing' }),
      ).toBe(true);
      expect(
        isLoginThrottleExempt('dsp@503cm.com', { APP_ENV: 'production' }),
      ).toBe(false);
      expect(isLoginThrottleExempt('dsp@503cm.com', { APP_ENV: 'staging' })).toBe(
        false,
      );
      expect(isLoginThrottleExempt('dsp@503cm.com', {})).toBe(false);
      expect(
        isLoginThrottleExempt('jane.doe@example.com', { APP_ENV: 'testing' }),
      ).toBe(false);
    });
  });
});

describe('AuthThrottlerGuard.shouldSkip', () => {
  const savedEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...savedEnv };
  });

  const guard = new AuthThrottlerGuard(
    { throttlers: [] } as never,
    {} as never,
    new Reflector(),
  );
  const shouldSkip = (ctx: ExecutionContext) =>
    (
      guard as unknown as {
        shouldSkip: (c: ExecutionContext) => Promise<boolean>;
      }
    ).shouldSkip(ctx);

  const markedHandler = () => undefined;
  CiQaLoginThrottleExempt()(markedHandler);
  const plainHandler = () => undefined;

  const contextFor = (handler: () => void, email: string) =>
    ({
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => ({ body: { email } }) }),
    }) as unknown as ExecutionContext;

  it('skips a marked route for a CI/QA account on testing', async () => {
    process.env.APP_ENV = 'testing';
    delete process.env.CI_QA_ACCOUNTS;
    await expect(
      shouldSkip(contextFor(markedHandler, 'dsp@503cm.com')),
    ).resolves.toBe(true);
  });

  it('does not skip unmarked routes, normal accounts or production', async () => {
    process.env.APP_ENV = 'testing';
    delete process.env.CI_QA_ACCOUNTS;
    await expect(
      shouldSkip(contextFor(plainHandler, 'dsp@503cm.com')),
    ).resolves.toBe(false);
    await expect(
      shouldSkip(contextFor(markedHandler, 'jane.doe@example.com')),
    ).resolves.toBe(false);

    process.env.APP_ENV = 'production';
    await expect(
      shouldSkip(contextFor(markedHandler, 'dsp@503cm.com')),
    ).resolves.toBe(false);
  });
});
