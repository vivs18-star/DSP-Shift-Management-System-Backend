import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { extname, isAbsolute, join, resolve, sep } from 'path';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuidSegment(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function safeSegment(value: string | null | undefined): string {
  return isUuidSegment(value) ? value : 'unknown';
}

/**
 * Rejects absolute paths, empty segments, and `..` so keys cannot escape
 * the uploads root / S3 prefix.
 */
export function assertSafeStorageKey(key: string): string {
  const trimmed = key.trim().replace(/\\/g, '/');
  if (!trimmed || isAbsolute(trimmed) || trimmed.startsWith('/')) {
    throw new BadRequestException('Invalid storage path');
  }
  const segments = trimmed.split('/');
  if (
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new BadRequestException('Invalid storage path');
  }
  return segments.join('/');
}

export function resolveAbsoluteStoragePath(
  uploadsRoot: string,
  key: string,
): string {
  const safe = assertSafeStorageKey(key);
  const root = resolve(uploadsRoot);
  const absolute = resolve(join(root, ...safe.split('/')));
  if (absolute !== root && !absolute.startsWith(root + sep)) {
    throw new BadRequestException('Invalid storage path');
  }
  return absolute;
}

/**
 * Object key layout matching the existing `uploads/` tree so disk and S3
 * share the same `storage_path` values.
 */
export function buildStorageKey(params: {
  entityType: string;
  orgId?: string;
  entityId?: string | null;
  originalFilename?: string | null;
  uniqueId?: string;
}): string {
  const orgId = safeSegment(params.orgId);
  const entityId = safeSegment(params.entityId);
  const unique = params.uniqueId ?? randomUUID();
  const ext = params.originalFilename ? extname(params.originalFilename) : '';
  const filename = `${unique}${ext}`;

  switch (params.entityType) {
    case 'PATIENT':
      return `client/${orgId}/${entityId}/${filename}`;
    case 'DSP':
      return `dsp/${orgId}/${entityId}/${filename}`;
    case 'CARE_COORDINATOR':
      return `care-coordinators/${entityId}/${filename}`;
    case 'USER':
      return `users/${orgId}/${entityId}/${filename}`;
    case 'SYSTEM':
      return `files/${orgId}/system/${filename}`;
    case 'SHIFT':
      return `shift/${orgId}/${entityId}/${filename}`;
    case 'CHAT':
      return `chat/${orgId}/${entityId}/${filename}`;
    case 'FORM_SUBMISSION':
      return `form-submissions/${orgId}/${entityId}/${filename}`;
    case 'RELEASE_UPDATE':
      return `release-updates/${entityId}/${filename}`;
    case 'TRAINING_CONTENT':
      return `training/${orgId}/${entityId}/${filename}`;
    case 'OTHER':
      return `others/${filename}`;
    default:
      return `files/${orgId}/misc/${filename}`;
  }
}
