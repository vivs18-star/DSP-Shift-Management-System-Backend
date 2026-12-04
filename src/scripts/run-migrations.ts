import 'dotenv/config';
import AppDataSource from '../config/type-orm/type-orm.config';
import { runMigrationsWithLock } from '../common/utils/run-migrations.util';

/**
 * HIGH-BUG-01: `npm run migration:up:prod` entry point, called once by
 * docker-entrypoint.sh before PM2 starts. Exits non-zero on any failure so the
 * container stops instead of serving traffic against an old schema.
 */
async function main(): Promise<void> {
  await AppDataSource.initialize();
  try {
    await runMigrationsWithLock(AppDataSource, (message) =>
      console.log(`[migrations] ${message}`),
    );
  } finally {
    await AppDataSource.destroy();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error('[migrations] Migration run failed:', error);
    process.exit(1);
  });
