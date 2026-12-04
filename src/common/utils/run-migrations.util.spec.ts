import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { ADVISORY_LOCK_KEYS } from './advisory-lock.util';
import { runMigrationsWithLock } from './run-migrations.util';

function buildDataSource(runMigrations: jest.Mock) {
  const runner = {
    connect: jest.fn().mockResolvedValue(undefined),
    query: jest.fn().mockResolvedValue([]),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const dataSource = {
    createQueryRunner: jest.fn(() => runner),
    runMigrations,
  } as unknown as DataSource;
  return { dataSource, runner };
}

describe('runMigrationsWithLock (HIGH-BUG-01)', () => {
  it('applies pending migrations under the schema advisory lock', async () => {
    const runMigrations = jest
      .fn()
      .mockResolvedValue([{ name: 'AddColumn1700000000000' }]);
    const { dataSource, runner } = buildDataSource(runMigrations);

    const applied = await runMigrationsWithLock(dataSource);

    expect(applied).toEqual(['AddColumn1700000000000']);
    expect(runner.query).toHaveBeenNthCalledWith(
      1,
      'SELECT pg_advisory_lock($1)',
      [ADVISORY_LOCK_KEYS.SCHEMA_MIGRATIONS],
    );
    expect(runner.query).toHaveBeenNthCalledWith(
      2,
      'SELECT pg_advisory_unlock($1)',
      [ADVISORY_LOCK_KEYS.SCHEMA_MIGRATIONS],
    );
    expect(runner.release).toHaveBeenCalled();
  });

  it('rethrows a failed migration so the container exits non-zero, and still unlocks', async () => {
    const runMigrations = jest
      .fn()
      .mockRejectedValue(new Error('column already exists'));
    const { dataSource, runner } = buildDataSource(runMigrations);

    await expect(runMigrationsWithLock(dataSource)).rejects.toThrow(
      'column already exists',
    );
    expect(runner.query).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1)', [
      ADVISORY_LOCK_KEYS.SCHEMA_MIGRATIONS,
    ]);
    expect(runner.release).toHaveBeenCalled();
  });

  it('uses a lock id no scheduled job shares', () => {
    const values = Object.values(ADVISORY_LOCK_KEYS);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('docker-entrypoint.sh (HIGH-BUG-01)', () => {
  const root = join(__dirname, '..', '..', '..');
  const entrypoint = readFileSync(join(root, 'docker-entrypoint.sh'), 'utf8');
  const pkg = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  ) as { scripts: Record<string, string> };

  it('runs migrations once, before PM2 starts the workers', () => {
    const migrate = entrypoint.indexOf('npm run --silent migration:up:prod');
    const pm2 = entrypoint.indexOf('exec pm2-runtime');
    expect(migrate).toBeGreaterThan(-1);
    expect(pm2).toBeGreaterThan(migrate);
    expect(entrypoint).toMatch(/^set -e$/m);
  });

  it('exits non-zero when migrations fail', () => {
    expect(entrypoint).toMatch(
      /if ! npm run --silent migration:up:prod; then[\s\S]*?exit 1[\s\S]*?fi/,
    );
  });

  it('points migration:up:prod at the locked runner', () => {
    expect(pkg.scripts['migration:up:prod']).toContain(
      'dist/scripts/run-migrations.js',
    );
  });
});
