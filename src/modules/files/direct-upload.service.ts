import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { validateBufferMagicBytes } from '@common/utils/file-magic-bytes';
import type { AuthTokenPayload } from '@common/types';
import { buildStorageKey, StorageService } from '@shared/storage';
import { FileRelatedEntityType } from './file-related-entity.enum';
import { FilesService, parseTagsInput } from './files.service';
import type {
  AbortDirectUploadDto,
  CompleteDirectUploadDto,
  InitDirectUploadDto,
} from './dto/direct-upload.dto';
import {
  DIRECT_UPLOAD_PART_BYTES,
  DIRECT_UPLOAD_URL_TTL_SECONDS,
  directUploadPartCount,
  normalizePartEtag,
  signDirectUploadClaim,
  verifyDirectUploadClaim,
  type DirectUploadClaim,
} from './direct-upload.token';

const MAGIC_PREFIX_BYTES = 64;

@Injectable()
export class DirectUploadService {
  constructor(
    private readonly filesService: FilesService,
    private readonly storage: StorageService,
  ) {}

  async init(user: AuthTokenPayload, body: InitDirectUploadDto) {
    const s3 = this.storage.getS3();
    if (!s3) {
      return { direct: false as const, uploads: [] };
    }
    const orgId = user.org_id;
    const userId = user.id;
    if (!orgId) throw new NotFoundException('Organization not found');
    if (!userId) throw new BadRequestException('User is required');

    const relatedEntityId = this.resolveRelatedEntityId(orgId, body);
    await this.filesService.assertCanAttachRelatedEntity(
      user,
      body.relatedEntityType,
      relatedEntityId,
    );

    const tags = this.resolveTags(body);
    const exp = Date.now() + DIRECT_UPLOAD_URL_TTL_SECONDS * 1000;
    const opened: Array<{ key: string; uploadId: string }> = [];

    try {
      const uploads: Array<{
        token: string;
        partSize: number;
        parts: Array<{ partNumber: number; url: string }>;
      }> = [];
      for (const file of body.files) {
        const partCount = directUploadPartCount(file.byteSize);
        const key = buildStorageKey({
          entityType: body.relatedEntityType,
          orgId,
          entityId: relatedEntityId,
          originalFilename: file.originalFilename,
        });
        const uploadId = await s3.createMultipartUpload({
          key,
          contentType: file.mimeType || undefined,
        });
        opened.push({ key, uploadId });
        const parts: Array<{ partNumber: number; url: string }> = [];
        for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
          parts.push({
            partNumber,
            url: await s3.presignUploadPart({
              key,
              uploadId,
              partNumber,
              expiresIn: DIRECT_UPLOAD_URL_TTL_SECONDS,
            }),
          });
        }
        const claim: DirectUploadClaim = {
          orgId,
          userId,
          key,
          uploadId,
          byteSize: file.byteSize,
          originalFilename: file.originalFilename,
          mimeType: file.mimeType?.trim() || null,
          relatedEntityType: body.relatedEntityType,
          relatedEntityId,
          documentType: body.documentType?.trim() || null,
          clientFileTypeId: body.clientFileTypeId ?? null,
          effectiveDate: body.effectiveDate ?? null,
          expirationDate: body.expirationDate ?? null,
          expiresAt: body.expiresAt ?? null,
          tags: tags.length ? tags.join(',') : null,
          exp,
        };
        uploads.push({
          token: signDirectUploadClaim(claim),
          partSize: DIRECT_UPLOAD_PART_BYTES,
          parts,
        });
      }
      return { direct: true as const, uploads };
    } catch (error) {
      await this.abortOpened(opened);
      throw error;
    }
  }

  async complete(user: AuthTokenPayload, body: CompleteDirectUploadDto) {
    const s3 = this.storage.getS3();
    if (!s3) {
      throw new BadRequestException('Direct upload is not available');
    }
    if (!user.org_id || !user.id) {
      throw new NotFoundException('Organization not found');
    }

    const savedIds: string[] = [];
    for (const file of body.files) {
      const claim = verifyDirectUploadClaim(file.token);
      this.assertClaimOwner(user, claim);
      await this.filesService.assertCanAttachRelatedEntity(
        user,
        claim.relatedEntityType as FileRelatedEntityType,
        claim.relatedEntityId,
      );
      const parts = this.orderedParts(claim.byteSize, file.parts);
      await s3.completeMultipartUpload({
        key: claim.key,
        uploadId: claim.uploadId,
        parts,
      });

      try {
        const [byteSize, prefix] = await Promise.all([
          s3.headContentLength(claim.key),
          s3.readObjectPrefix(claim.key, MAGIC_PREFIX_BYTES),
        ]);
        if (byteSize !== claim.byteSize) {
          throw new BadRequestException(
            `Uploaded size does not match ${claim.originalFilename}`,
          );
        }
        if (!validateBufferMagicBytes(prefix, 'documentsAndImages')) {
          throw new BadRequestException(
            `File type not allowed (magic bytes): ${claim.originalFilename}`,
          );
        }

        const record = await this.filesService.createRecordForExistingObject({
          orgId: claim.orgId,
          uploadedByUserId: claim.userId,
          relatedEntityType: claim.relatedEntityType as FileRelatedEntityType,
          relatedEntityId: claim.relatedEntityId,
          storagePath: claim.key,
          originalFilename: claim.originalFilename,
          byteSize,
          mimeType: claim.mimeType,
          documentType: claim.documentType,
          clientFileTypeId: claim.clientFileTypeId,
          effectiveDate: claim.effectiveDate,
          expirationDate: claim.expirationDate,
          expiresAt: claim.expiresAt,
          tags: parseTagsInput(claim.tags),
        });
        savedIds.push(record.id);
      } catch (error) {
        await this.storage.deleteObject(claim.key).catch(() => undefined);
        throw error;
      }
    }

    return { uploaded: savedIds.length, fileIds: savedIds };
  }

  async abort(user: AuthTokenPayload, body: AbortDirectUploadDto) {
    const s3 = this.storage.getS3();
    if (!s3 || !user.org_id || !user.id) return { aborted: 0 };
    let aborted = 0;
    for (const token of body.tokens) {
      try {
        const claim = verifyDirectUploadClaim(token);
        this.assertClaimOwner(user, claim);
        await s3.abortMultipartUpload({
          key: claim.key,
          uploadId: claim.uploadId,
        });
        aborted += 1;
      } catch {
        // The session may already be completed or expired.
      }
    }
    return { aborted };
  }

  private resolveRelatedEntityId(
    orgId: string,
    body: InitDirectUploadDto,
  ): string {
    const relatedEntityId =
      body.relatedEntityType === FileRelatedEntityType.SYSTEM
        ? orgId
        : body.relatedEntityId;
    if (!relatedEntityId) {
      throw new BadRequestException('relatedEntityId is required');
    }
    return relatedEntityId;
  }

  private resolveTags(body: InitDirectUploadDto): string[] {
    if (
      body.relatedEntityType === FileRelatedEntityType.SYSTEM &&
      body.systemRecordName?.trim()
    ) {
      return parseTagsInput(
        `${body.systemRecordName.trim()},${body.tags ?? ''}`,
      );
    }
    return parseTagsInput(body.tags);
  }

  private assertClaimOwner(
    user: AuthTokenPayload,
    claim: DirectUploadClaim,
  ): void {
    if (claim.orgId !== user.org_id || claim.userId !== user.id) {
      throw new BadRequestException('Invalid upload token');
    }
  }

  private orderedParts(
    byteSize: number,
    parts: Array<{ partNumber: number; etag: string }>,
  ): Array<{ partNumber: number; etag: string }> {
    const expected = directUploadPartCount(byteSize);
    if (parts.length !== expected) {
      throw new BadRequestException('Upload is missing parts');
    }
    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    for (let index = 0; index < expected; index += 1) {
      if (sorted[index]?.partNumber !== index + 1) {
        throw new BadRequestException('Upload is missing parts');
      }
    }
    return sorted.map((part) => ({
      partNumber: part.partNumber,
      etag: normalizePartEtag(part.etag),
    }));
  }

  private async abortOpened(
    opened: Array<{ key: string; uploadId: string }>,
  ): Promise<void> {
    const s3 = this.storage.getS3();
    if (!s3) return;
    await Promise.all(
      opened.map((item) =>
        s3.abortMultipartUpload(item).catch(() => undefined),
      ),
    );
  }
}
