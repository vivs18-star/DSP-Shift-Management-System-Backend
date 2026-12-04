import { BadRequestException } from '@nestjs/common';

/**
 * Parses the `:after` path value of the offline-sync endpoint (unix seconds)
 * into a Date. A value that is not a finite number would otherwise become an
 * `Invalid Date` and surface as a database error, so it is a 400 instead.
 */
export function parseSyncTimestamp(after: string | undefined | null): Date {
  const raw = (after ?? '').trim();
  const unixSeconds = raw === '' ? Number.NaN : Number(raw);
  const utcTimestamp = new Date(unixSeconds * 1000);

  if (!Number.isFinite(unixSeconds) || Number.isNaN(utcTimestamp.getTime())) {
    throw new BadRequestException('Invalid timestamp');
  }
  return utcTimestamp;
}
