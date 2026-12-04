import { DataSource } from 'typeorm';

/**
 * Stable lock ids for scheduled jobs. Postgres advisory locks share one global
 * namespace, so every job must take its id from here — two jobs reusing a value
 * would silently block each other.
 */
export const ADVISORY_LOCK_KEYS = {
  SHIFT_ALERTS: 920101,
  MISSING_CLOCK_OUT_ALERTS: 920102,
  DUE_EMAIL_ALERTS: 920103,
  CARE_PLAN_RENEWALS: 920104,
  SHIFT_SCHEDULE_ROLL_FORWARD: 920105,
  MONTHLY_HOURS_RESET: 920106,
  MONTHLY_MILES_RESET: 920107,
  EXPIRED_CONFIRMATIONS_SWEEP: 920108,
  STUCK_HOURS_RECONCILE: 920109,
  WORKFLOW_DUE_JOBS: 920110,
  WEEKLY_PERMISSION_REPORT: 920111,
  TAG_PURGE: 920112,
  CHECKLIST_JOB_SWEEP: 920113,
  CHECKLIST_JOB_PURGE: 920114,
  DSP_MATCH_DAILY_OFFERS: 920115,
  AI_AUDIT_WEEKLY: 920116,
  AI_AUDIT_MONTHLY: 920117,
  DOCUMENT_VALIDATION_BOT: 920118,
  DOCUMENT_VALIDATION_AI_AUDIT: 920119,
  /** Container start-up migrations (docker-entrypoint.sh → run-migrations). */
  SCHEMA_MIGRATIONS: 920120,
  /** Container start-up Guardian QA account seeding (non-production only). */
  GUARDIAN_QA_ACCOUNTS: 920121,
} as const;

/**
 * Runs `job` only if this process wins the advisory lock, and returns whether
 * it ran.
 *
 * NODE_APP_INSTANCE keeps one PM2 cluster to a single scheduler, but two
 * containers each have a worker 0, so cron bodies still need this.
 *
 * Uses a dedicated QueryRunner because a pooled `dataSource.query()` can lock
 * and unlock on different connections, which leaks the lock for the lifetime of
 * the process. Takes `pg_try_advisory_lock` rather than `pg_advisory_lock` so a
 * peer skips the tick instead of queueing behind it and re-running the job a
 * moment later.
 */
export async function withAdvisoryLock(
  dataSource: DataSource,
  key: number,
  job: () => Promise<void>,
): Promise<boolean> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    const rows = (await runner.query(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [key],
    )) as Array<{ locked: boolean }>;

    if (!rows?.[0]?.locked) return false;

    try {
      await job();
    } finally {
      await runner.query('SELECT pg_advisory_unlock($1)', [key]);
    }
    return true;
  } finally {
    await runner.release();
  }
}
