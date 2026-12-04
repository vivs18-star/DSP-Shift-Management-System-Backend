import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveDbSsl } from './db-ssl.config';

describe('resolveDbSsl (LOW-SEC-05)', () => {
  let dir: string;
  let caPath: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'db-ssl-'));
    caPath = join(dir, 'ca.pem');
    writeFileSync(
      caPath,
      '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n',
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('verifies the certificate in production with the CA bundle', () => {
    const ssl = resolveDbSsl({
      NODE_ENV: 'production',
      DB_SSL_CA_PATH: caPath,
    });
    expect(ssl).not.toBe(false);
    expect(ssl && ssl.rejectUnauthorized).toBe(true);
    expect(ssl && ssl.ca).toContain('BEGIN CERTIFICATE');
  });

  it('fails to boot in production when the CA path is not set', () => {
    expect(() => resolveDbSsl({ NODE_ENV: 'production' })).toThrow(
      /DB_SSL_CA_PATH/,
    );
  });

  it('fails to boot in production when the CA file is missing', () => {
    expect(() =>
      resolveDbSsl({
        NODE_ENV: 'production',
        DB_SSL_CA_PATH: join(dir, 'missing.pem'),
      }),
    ).toThrow(/not found/);
  });

  it('never accepts an unverified certificate outside development', () => {
    for (const NODE_ENV of ['test', 'staging', undefined]) {
      const ssl = resolveDbSsl({ NODE_ENV, DB_SSL: 'true' });
      expect(ssl).toEqual({ rejectUnauthorized: true });
    }
  });

  it('ignores the old DB_SSL_REJECT_UNAUTHORIZED opt-out', () => {
    const ssl = resolveDbSsl({
      NODE_ENV: 'test',
      DB_SSL: 'true',
      DB_SSL_REJECT_UNAUTHORIZED: 'false',
    });
    expect(ssl && ssl.rejectUnauthorized).toBe(true);
  });

  it('keeps TLS off for local development and when DB_SSL=false', () => {
    expect(resolveDbSsl({ NODE_ENV: 'development' })).toBe(false);
    expect(resolveDbSsl({ NODE_ENV: 'production', DB_SSL: 'false' })).toBe(
      false,
    );
  });
});
