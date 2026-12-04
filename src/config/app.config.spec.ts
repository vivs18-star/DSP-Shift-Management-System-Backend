import { DEFAULT_NATIVE_APP_ORIGINS, resolveCorsOrigins } from './app.config';

describe('resolveCorsOrigins', () => {
  it('allows any origin when FRONTEND_BASE_URL is unset (local dev)', () => {
    expect(resolveCorsOrigins({})).toBe('*');
  });

  it('adds the Capacitor iOS/Android WebView origins to the web allowlist', () => {
    const origins = resolveCorsOrigins({
      FRONTEND_BASE_URL:
        'https://testing.unitydsp.org/, https://testing.unitydsp.com',
    });

    expect(origins).toEqual([
      'https://testing.unitydsp.org',
      'https://testing.unitydsp.com',
      ...DEFAULT_NATIVE_APP_ORIGINS,
    ]);
    expect(origins).toContain('capacitor://localhost');
    expect(origins).toContain('https://localhost');
  });

  it('appends extra MOBILE_APP_ORIGINS without duplicates', () => {
    const origins = resolveCorsOrigins({
      FRONTEND_BASE_URL: 'https://unitydsp.com',
      MOBILE_APP_ORIGINS: 'capacitor://app.unitydsp.com,https://localhost',
    });

    expect(origins).toContain('capacitor://app.unitydsp.com');
    const list = origins as string[];
    expect(list.filter((o) => o === 'https://localhost')).toHaveLength(1);
  });
});
