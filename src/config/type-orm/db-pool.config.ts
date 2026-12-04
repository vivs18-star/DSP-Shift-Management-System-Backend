import { parseInt } from '@common/utils';

type Env = Record<string, string | undefined>;

/**
 * Default number of Postgres connections each API task may hold.
 *
 * Kept small on purpose: the testing service runs several tasks (and twice
 * as many while a deploy runs old and new tasks side by side) against a small
 * RDS instance, so a large per-task pool exhausts the database's connection
 * slots. Override per environment with `DB_POOL_SIZE`.
 */
export const DEFAULT_DB_POOL_SIZE = 10;
export const DB_CONNECTION_TIMEOUT_MILLIS = 10000;
export const DB_IDLE_TIMEOUT_MILLIS = 10000;

export function resolveDbPoolSize(env: Env = process.env): number {
  const parsed = parseInt(env.DB_POOL_SIZE);
  return parsed && parsed > 0 ? parsed : DEFAULT_DB_POOL_SIZE;
}
