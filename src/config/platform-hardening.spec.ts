import {
  buildCorsOptions,
  isOriginAllowed,
  resolveAllowedHeaders,
  resolveAllowedOrigins,
} from './cors.config';
import { describeSecretKeyProblem } from './secret-key.config';
import { resolveSwaggerAccess, swaggerBasicAuth } from './swagger-access.config';

const env = (values: Record<string, string>): NodeJS.ProcessEnv =>
  values as NodeJS.ProcessEnv;

describe('CORS allowlist (MED-SEC-03)', () => {
  it('fails startup in production when the allowlist is empty', () => {
    expect(() =>
      resolveAllowedOrigins(env({ NODE_ENV: 'production', FRONTEND_BASE_URL: '' })),
    ).toThrow(/FRONTEND_BASE_URL/);
    expect(() => buildCorsOptions(env({ NODE_ENV: 'production' }))).toThrow();
  });

  it('does not fall back to a wildcard origin', () => {
    const allowed = resolveAllowedOrigins(env({ NODE_ENV: 'development' }));
    expect(allowed).not.toContain('*');
  });

  it('allows the configured origins and native shells in production', () => {
    const production = env({
      NODE_ENV: 'production',
      FRONTEND_BASE_URL: 'https://unitydsp.com/, https://unitydsp.org',
    });
    expect(isOriginAllowed('https://unitydsp.com', production)).toBe(true);
    expect(isOriginAllowed('https://unitydsp.org', production)).toBe(true);
    expect(isOriginAllowed('capacitor://localhost', production)).toBe(true);
    expect(isOriginAllowed('https://evil.example', production)).toBe(false);
  });

  it('allows plain localhost only outside production', () => {
    const production = env({
      NODE_ENV: 'production',
      FRONTEND_BASE_URL: 'https://unitydsp.com',
    });
    const development = env({ NODE_ENV: 'development' });
    expect(isOriginAllowed('http://localhost', production)).toBe(false);
    expect(isOriginAllowed('http://localhost:5173', production)).toBe(false);
    expect(isOriginAllowed('http://localhost:5173', development)).toBe(true);
  });

  it('lists explicit request headers instead of "*"', () => {
    const headers = resolveAllowedHeaders(
      env({ CORS_ALLOWED_HEADERS: 'X-Extra' }),
    );
    expect(headers).not.toContain('*');
    expect(headers).toEqual(
      expect.arrayContaining(['Authorization', 'Content-Type', 'X-Extra']),
    );
  });

  it('answers the CORS origin callback from the allowlist', () => {
    const options = buildCorsOptions(
      env({ NODE_ENV: 'production', FRONTEND_BASE_URL: 'https://unitydsp.com' }),
    );
    const callback = jest.fn();
    options.origin('https://evil.example', callback);
    expect(callback).toHaveBeenCalledWith(null, false);
    expect(options.credentials).toBe(true);
  });

  it("always allows the deployment's own web origins (issue #1276)", () => {
    const testing = env({
      NODE_ENV: 'production',
      FRONTEND_BASE_URL: 'https://d28h7ywkjusbqt.cloudfront.net',
      BRANCH_NAME: 'testing',
    });
    expect(isOriginAllowed('https://testing.unitydsp.com', testing)).toBe(true);
    expect(isOriginAllowed('https://testing.unitydsp.org', testing)).toBe(true);
    // Another environment's origins stay blocked.
    expect(isOriginAllowed('https://staging.unitydsp.com', testing)).toBe(
      false,
    );

    const staging = env({
      NODE_ENV: 'production',
      FRONTEND_BASE_URL: 'https://d3s4ohzrv3rgmb.cloudfront.net',
      APP_ENV: 'staging',
    });
    expect(isOriginAllowed('https://staging.unitydsp.com', staging)).toBe(true);
    expect(isOriginAllowed('https://testing.unitydsp.com', staging)).toBe(
      false,
    );
  });

  it('adds CORS_ORIGINS to the allowlist', () => {
    const production = env({
      NODE_ENV: 'production',
      FRONTEND_BASE_URL: 'https://unitydsp.com',
      CORS_ORIGINS: 'https://qa.example.com/, https://other.example.com',
    });
    expect(isOriginAllowed('https://qa.example.com', production)).toBe(true);
    expect(isOriginAllowed('https://other.example.com', production)).toBe(true);
  });

  it('still requires FRONTEND_BASE_URL in production', () => {
    expect(() =>
      resolveAllowedOrigins(
        env({ NODE_ENV: 'production', BRANCH_NAME: 'testing' }),
      ),
    ).toThrow(/FRONTEND_BASE_URL/);
  });

  it('answers preflights with 204 and caches them', () => {
    const options = buildCorsOptions(env({ NODE_ENV: 'development' }));
    expect(options.optionsSuccessStatus).toBe(204);
    expect(options.preflightContinue).toBe(false);
    expect(options.maxAge).toBeGreaterThan(0);
    expect(options.methods).toEqual(expect.arrayContaining(['POST', 'OPTIONS']));
  });
});

describe('Swagger exposure (MED-SEC-04)', () => {
  it('is open in development', () => {
    expect(resolveSwaggerAccess(env({ NODE_ENV: 'development' }))).toEqual({
      mode: 'open',
    });
  });

  it('is not mounted in production without credentials', () => {
    expect(resolveSwaggerAccess(env({ NODE_ENV: 'production' }))).toEqual({
      mode: 'disabled',
    });
  });

  it('requires basic auth in production when credentials are set', () => {
    expect(
      resolveSwaggerAccess(
        env({
          NODE_ENV: 'production',
          SWAGGER_USER: 'qa',
          SWAGGER_PASSWORD: 'pw',
        }),
      ),
    ).toEqual({ mode: 'basic-auth', user: 'qa', password: 'pw' });
  });

  const run = (path: string, authorization?: string) => {
    const middleware = swaggerBasicAuth('qa', 'pw');
    const res = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const next = jest.fn();
    middleware(
      { path, headers: authorization ? { authorization } : {} } as never,
      res as never,
      next,
    );
    return { res, next };
  };

  it('rejects the docs without credentials and accepts the right ones', () => {
    expect(run('/api/docs').res.status).toHaveBeenCalledWith(401);
    expect(run('/api/docs-json').res.status).toHaveBeenCalledWith(401);
    const wrong = `Basic ${Buffer.from('qa:nope').toString('base64')}`;
    expect(run('/api/docs', wrong).res.status).toHaveBeenCalledWith(401);
    const right = `Basic ${Buffer.from('qa:pw').toString('base64')}`;
    expect(run('/api/docs', right).next).toHaveBeenCalled();
  });

  it('leaves other API routes alone', () => {
    expect(run('/api/health').next).toHaveBeenCalled();
  });
});

describe('SECRET_KEY guard (MED-SEC-07)', () => {
  it('refuses a missing key', () => {
    expect(describeSecretKeyProblem(env({}))).toMatch(/missing/);
  });

  it('refuses the old default', () => {
    expect(
      describeSecretKeyProblem(env({ SECRET_KEY: 'defaultSecretKey' })),
    ).toMatch(/default/);
  });

  it('refuses a short key in production', () => {
    expect(
      describeSecretKeyProblem(
        env({ NODE_ENV: 'production', SECRET_KEY: 'short-key' }),
      ),
    ).toMatch(/32 bytes/);
  });

  it('accepts a strong key', () => {
    expect(
      describeSecretKeyProblem(
        env({ NODE_ENV: 'production', SECRET_KEY: 'x'.repeat(48) }),
      ),
    ).toBeNull();
  });
});
