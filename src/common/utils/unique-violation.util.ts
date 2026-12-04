import { QueryFailedError } from 'typeorm';

/** True when `error` is a Postgres unique violation (23505) on `constraint`. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string; constraint?: string };
    }
  ).driverError;
  return (
    driverError?.code === '23505' && driverError?.constraint === constraint
  );
}
