import { DataSource } from 'typeorm';
import { ADVISORY_LOCK_KEYS } from './advisory-lock.util';

/**
 * HIGH-BUG-01: runs pending TypeORM migrations once per deploy.
 *
 * docker-entrypoint.sh calls this before PM2 starts its workers, so the
 * migrations run once per container rather than once per worker. Several ECS
 * tasks can start at the same time, so the run is serialised with a blocking
 * Postgres advisory lock: the first task applies the migrations and the others
 * wait, then find nothing pending.
 *
 * Any failure is rethrown so the caller can exit non-zero and the container
 * never boots against a stale schema.
 */
export async function runMigrationsWithLock(
  dataSource: DataSource,
  log: (message: string) => void = () => undefined,
): Promise<string[]> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    log('Waiting for the schema migration lock...');
    await runner.query('SELECT pg_advisory_lock($1)', [
      ADVISORY_LOCK_KEYS.SCHEMA_MIGRATIONS,
    ]);
    try {
      const applied = await dataSource.runMigrations();
      const names = applied.map((migration) => migration.name);
      log(
        names.length > 0
          ? `Applied ${names.length} migration(s): ${names.join(', ')}`
          : 'No pending migrations',
      );
      return names;
    } finally {
      await runner.query('SELECT pg_advisory_unlock($1)', [
        ADVISORY_LOCK_KEYS.SCHEMA_MIGRATIONS,
      ]);
    }
  } finally {
    await runner.release();
  }
}
