import * as path from 'path';
import type { Request } from 'express';

import { FileRelatedEntityType } from './file-related-entity.enum';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidSegment(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

type ReqWithUser = Request & { user?: { org_id?: string; id?: string } };

export function orgIdFromRequest(req: Request): string {
  const id = (req as ReqWithUser).user?.org_id;
  return isUuidSegment(id) ? id : 'unknown';
}

/**
 * Disk layout under `uploads/`:
 * - `client/{orgId}/{patientId}/` — client (patient) documents
 * - `dsp/{orgId}/{dspUserId}/` — DSP documents
 * - `users/{orgId}/{userId}/` — user profile images
 * - `care-coordinators/{coordinatorId}/` — same tree as legacy uploads (no extra org segment)
 * - `files/{orgId}/system/` — org-level system files (JWT org only)
 * - `files/{orgId}/misc/` — version uploads and anything without typed linkage in multipart body
 */
export function resolveAdminMultipartDestinationDir(req: Request): string {
  const orgId = orgIdFromRequest(req);
  const base = path.join(process.cwd(), 'uploads');
  const body = req.body as
    | { relatedEntityType?: string; relatedEntityId?: string }
    | undefined;
  const type = body?.relatedEntityType;
  const entityId = body?.relatedEntityId;

  if (type === FileRelatedEntityType.SYSTEM) {
    return path.join(base, 'files', orgId, 'system');
  }

  if (isUuidSegment(entityId)) {
    if (type === FileRelatedEntityType.PATIENT) {
      return path.join(base, 'client', orgId, entityId);
    }
    if (type === FileRelatedEntityType.DSP) {
      return path.join(base, 'dsp', orgId, entityId);
    }
    if (type === FileRelatedEntityType.CARE_COORDINATOR) {
      return path.join(base, 'care-coordinators', entityId);
    }
    if (type === FileRelatedEntityType.USER) {
      return path.join(base, 'users', orgId, entityId);
    }
    if (type === FileRelatedEntityType.SHIFT) {
      return path.join(base, 'shift', orgId, entityId);
    }
  }

  return path.join(base, 'files', orgId, 'misc');
}

/** POST /user/me/profile-image — profile photos for the authenticated user. */
export function resolveUserProfileUploadDir(req: Request): string {
  const orgId = orgIdFromRequest(req);
  const userId = (req as ReqWithUser).user?.id;
  const safeOrg = isUuidSegment(orgId) ? orgId : 'unknown';
  const safeUser = isUuidSegment(userId) ? userId : 'unknown';
  return path.join(process.cwd(), 'uploads', 'users', safeOrg, safeUser);
}

/** POST /care-coordinators/:id/files — uses existing `care-coordinators/{id}/` folders. */
export function resolveCareCoordinatorUploadDir(
  _req: Request,
  coordinatorIdParam: string | undefined,
): string {
  const ccId = coordinatorIdParam;
  const safeCc = isUuidSegment(ccId) ? ccId : 'unknown';
  return path.join(process.cwd(), 'uploads', 'care-coordinators', safeCc);
}
