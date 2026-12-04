import 'dotenv/config';
import AppDataSource from '../config/type-orm/type-orm.config';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '../common/utils/advisory-lock.util';
import {
  GuardianQaLogger,
  isProductionEnvironment,
  parseGuardianQaAccounts,
  seedGuardianQaAccounts,
} from './guardian-qa-accounts.util';
import { seedGuardianQaTestData } from './guardian-qa-test-data.util';

/**
 * `npm run seed:guardian-qa:prod` entry point (issues #1285, #1307), called by
 * docker-entrypoint.sh right after migrations when GUARDIAN_QA_ACCOUNTS is set.
 * Upserts the QA accounts, then their test data (clients, care plans, shifts).
 *
 * Exits 0 without touching the database when the variable is empty or the
 * environment is production. A failure is logged and exits non-zero; the
 * entrypoint treats that as a warning so a bad QA secret never takes the
 * testing API down.
 */
const logger: GuardianQaLogger = {
  log: (message) => console.log(`[guardian-qa] ${message}`),
  warn: (message) => console.warn(`[guardian-qa] ${message}`),
};

async function main(): Promise<void> {
  if (isProductionEnvironment()) {
    logger.warn(
      'Production environment: refusing to seed Guardian QA accounts.',
    );
    return;
  }

  const accounts = parseGuardianQaAccounts(
    process.env.GUARDIAN_QA_ACCOUNTS,
    logger,
  );
  if (accounts.length === 0) {
    logger.log('GUARDIAN_QA_ACCOUNTS is empty; nothing to seed.');
    return;
  }

  logger.log(`Seeding ${accounts.length} Guardian QA account(s)...`);
  await AppDataSource.initialize();
  try {
    const ran = await withAdvisoryLock(
      AppDataSource,
      ADVISORY_LOCK_KEYS.GUARDIAN_QA_ACCOUNTS,
      async () => {
        const results = await seedGuardianQaAccounts(AppDataSource, accounts, {
          logger,
        });
        // Issue #1307: clients, care plans and shifts for the role accounts.
        // A failure here keeps the accounts (their transaction has committed).
        try {
          await seedGuardianQaTestData(AppDataSource, results, { logger });
        } catch (error: unknown) {
          const message =
            error instanceof Error ? error.message : String(error);
          logger.warn(`QA test data seeding failed: ${message}`);
        }
      },
    );
    if (!ran) {
      logger.log('Another task is seeding the QA accounts; skipped.');
    }
  } finally {
    await AppDataSource.destroy();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    // Only the message: the error never carries a password, but a driver
    // error object could include query parameters (the password hash).
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[guardian-qa] Seeding failed: ${message}`);
    process.exit(1);
  });
