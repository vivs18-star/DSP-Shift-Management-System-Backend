import { createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { FILES_UPLOAD_MAX_BYTES } from './admin-files-upload.storage';

/** 8MB parts. S3 requires every part except the last to be at least 5MB. */
export const DIRECT_UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const DIRECT_UPLOAD_URL_TTL_SECONDS = 15 * 60;

export type DirectUploadClaim = {
  orgId: string;
  userId: string;
  key: string;
  uploadId: string;
  byteSize: number;
  originalFilename: string;
  mimeType: string | null;
  relatedEntityType: string;
  relatedEntityId: string;
  documentType: string | null;
  clientFileTypeId: string | null;
  effectiveDate: string | null;
  expirationDate: string | null;
  expiresAt: string | null;
  tags: string | null;
  exp: number;
};

export function directUploadPartCount(byteSize: number): number {
  if (!Number.isFinite(byteSize) || byteSize < 1) {
    throw new BadRequestException('File is empty');
  }
  if (byteSize > FILES_UPLOAD_MAX_BYTES) {
    throw new BadRequestException('File is too large. Maximum size is 50MB.');
  }
  return Math.ceil(byteSize / DIRECT_UPLOAD_PART_BYTES);
}

export function signDirectUploadClaim(claim: DirectUploadClaim): string {
  const payload = Buffer.from(JSON.stringify(claim)).toString('base64url');
  const signature = createHmac('sha256', directUploadSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyDirectUploadClaim(token: string): DirectUploadClaim {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) {
    throw new BadRequestException('Invalid upload token');
  }
  const expected = createHmac('sha256', directUploadSecret())
    .update(payload)
    .digest('base64url');
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new BadRequestException('Invalid upload token');
  }
  let claim: DirectUploadClaim;
  try {
    claim = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as DirectUploadClaim;
  } catch {
    throw new BadRequestException('Invalid upload token');
  }
  if (!claim?.key || !claim.uploadId || !claim.orgId || !claim.userId) {
    throw new BadRequestException('Invalid upload token');
  }
  if (!Number.isFinite(claim.exp) || claim.exp < Date.now()) {
    throw new BadRequestException('Upload session expired');
  }
  if (
    !Number.isFinite(claim.byteSize) ||
    claim.byteSize < 1 ||
    claim.byteSize > FILES_UPLOAD_MAX_BYTES
  ) {
    throw new BadRequestException('Invalid upload token');
  }
  return claim;
}

export function normalizePartEtag(etag: string): string {
  const trimmed = etag.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new BadRequestException('Invalid upload part');
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed;
  return `"${trimmed}"`;
}

function directUploadSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === 'defaultSecretKey') {
    throw new Error('JWT_SECRET is required to sign direct uploads');
  }
  return secret;
}
