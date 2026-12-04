import {
  isSecretAuditRoute,
  sanitizeAuditHeaders,
  sanitizeAuditRequestBody,
  serializeAuditResponseBody,
} from './audit-log-sanitize';

describe('audit-log-sanitize', () => {
  it('keeps allow-listed headers and drops authorization and cookie', () => {
    expect(
      sanitizeAuditHeaders({
        authorization: 'Bearer secret-jwt',
        cookie: 'session=abc',
        'content-type': 'application/json',
        'user-agent': 'jest',
        'x-custom': 'drop-me',
      }),
    ).toEqual({
      'content-type': 'application/json',
      'user-agent': 'jest',
    });
  });

  it('masks sensitive request body fields', () => {
    expect(
      sanitizeAuditRequestBody({
        email: 'a@b.com',
        password: 'plain',
        refreshToken: 'rt',
      }),
    ).toEqual({
      email: 'a@b.com',
      password: '***',
      refreshToken: '***',
    });
  });

  it('omits response bodies on auth routes', () => {
    expect(
      serializeAuditResponseBody('/api/auth/login', { token: 'jwt' }),
    ).toBeUndefined();
    expect(serializeAuditResponseBody('/api/patients', { ok: true })).toBe(
      '{"ok":true}',
    );
  });

  it('detects secret audit routes', () => {
    expect(isSecretAuditRoute('/api/auth/refresh-token')).toBe(true);
    expect(isSecretAuditRoute('/api/auth/login')).toBe(true);
    expect(isSecretAuditRoute('/api/patients/1')).toBe(false);
  });

  it('omits response bodies on developer credential routes', () => {
    expect(
      serializeAuditResponseBody(
        '/api/developer-applications/abc/credentials/sandbox/rotate',
        { apiKey: 'rg_sandbox_secret' },
      ),
    ).toBeUndefined();
    expect(isSecretAuditRoute('/api/sandbox/token')).toBe(true);
  });

  it('masks api keys in request bodies', () => {
    expect(sanitizeAuditRequestBody({ apiKey: 'rg_sandbox_x' })).toEqual({
      apiKey: '***',
    });
  });
});
