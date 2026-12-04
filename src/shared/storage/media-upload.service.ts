import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  validateBufferMagicBytes,
  type FileMagicProfile,
} from '@common/utils/file-magic-bytes';
import * as fs from 'fs/promises';
import * as path from 'path';
import { buildStorageKey } from './storage-key.util';
import {
  isHttpUrl,
  isLegacyUploadPath,
  legacyUploadPathToStorageKey,
  storedPathToStorageKey,
} from './storage-path.util';
import { StorageService } from './storage.service';

@Injectable()
export class MediaUploadService {
  constructor(
    private readonly storage: StorageService,
    private readonly configService: ConfigService,
  ) {}

  async uploadVisitPhotos(params: {
    orgId: string;
    scopeId: string;
    files: Express.Multer.File[];
  }): Promise<string[]> {
    return this.uploadMulterFiles({
      orgId: params.orgId,
      entityType: 'SHIFT',
      entityId: params.scopeId,
      files: params.files,
      profile: 'shiftPhotos',
    });
  }

  async uploadChatAttachment(params: {
    orgId: string;
    threadId: string;
    file: Express.Multer.File;
  }): Promise<string> {
    const [key] = await this.uploadMulterFiles({
      orgId: params.orgId,
      entityType: 'CHAT',
      entityId: params.threadId,
      files: [params.file],
      profile: 'documentsAndImages',
    });
    if (!key) {
      throw new BadRequestException('Failed to upload attachment');
    }
    return key;
  }

  async uploadReleaseVideo(params: {
    releaseUpdateId: string;
    file: Express.Multer.File;
  }): Promise<{ key: string; byteSize: number }> {
    const body = await this.readMulterBody(params.file);
    let key: string | null = null;

    try {
      if (!validateBufferMagicBytes(body, 'releaseVideo')) {
        throw new BadRequestException(
          'Video content is invalid. Upload MP4, WebM, or MOV.',
        );
      }

      key = buildStorageKey({
        entityType: 'RELEASE_UPDATE',
        entityId: params.releaseUpdateId,
        originalFilename: params.file.originalname,
      });
      await this.storage.putObject({
        key,
        body,
        contentType: params.file.mimetype || undefined,
        contentLength: body.length,
      });
      return { key, byteSize: body.length };
    } catch (error) {
      if (key) {
        await this.storage.deleteObject(key).catch(() => undefined);
      }
      throw error;
    } finally {
      await this.discardMulterTemp(params.file);
    }
  }

  async deleteStoredPath(stored: string): Promise<void> {
    const trimmed = stored?.trim() ?? '';
    if (!trimmed) return;

    const key = storedPathToStorageKey(trimmed);
    if (key) {
      await this.storage.deleteObject(key).catch(() => undefined);
      return;
    }

    if (isLegacyUploadPath(trimmed)) {
      const relative = trimmed.startsWith('http')
        ? legacyUploadPathToStorageKey(trimmed)
        : trimmed.replace(/^\//, '');
      if (!relative) return;
      const absPath = path.join(process.cwd(), relative);
      await fs.unlink(absPath).catch(() => undefined);
    }
  }

  /**
   * Turn a stored key or legacy `/uploads/...` path into a browser-fetchable URL.
   * S3 → presigned https URL; disk → `{backendUrl}/uploads/{key}`.
   */
  async resolveDisplayUrl(
    stored: string,
    options?: { filename?: string; mimeType?: string },
  ): Promise<string> {
    const trimmed = stored?.trim() ?? '';
    if (!trimmed) return trimmed;
    if (isHttpUrl(trimmed)) return trimmed;

    const key = storedPathToStorageKey(trimmed);
    if (!key) {
      return this.withBackendBase(
        trimmed.startsWith('/') ? trimmed : `/${trimmed}`,
      );
    }

    try {
      const signed = await this.storage.getSignedDownloadUrl({
        key,
        filename: options?.filename,
        mimeType: options?.mimeType,
        expiresIn: this.storage.signedUrlExpiresIn,
        contentDisposition: 'inline',
      });
      if (isHttpUrl(signed)) return signed;
      return this.withBackendBase(
        signed.startsWith('/') ? signed : `/${signed}`,
      );
    } catch {
      if (isLegacyUploadPath(trimmed)) {
        return this.withBackendBase(
          trimmed.startsWith('/') ? trimmed : `/${trimmed}`,
        );
      }
      return trimmed;
    }
  }

  async resolveDisplayUrls(
    storedPaths: string[],
    options?: { filename?: string; mimeType?: string },
  ): Promise<string[]> {
    return Promise.all(
      storedPaths.map((stored) => this.resolveDisplayUrl(stored, options)),
    );
  }

  private withBackendBase(relativeOrAbsolutePath: string): string {
    if (isHttpUrl(relativeOrAbsolutePath)) return relativeOrAbsolutePath;
    const baseUrl = (
      this.configService.get<string>('backendUrl') ?? ''
    ).replace(/\/+$/, '');
    const pathPart = relativeOrAbsolutePath.startsWith('/')
      ? relativeOrAbsolutePath
      : `/${relativeOrAbsolutePath}`;
    return `${baseUrl}${pathPart}`;
  }

  private async uploadMulterFiles(params: {
    orgId: string;
    entityType: string;
    entityId: string;
    files: Express.Multer.File[];
    profile: FileMagicProfile;
  }): Promise<string[]> {
    if (!params.files?.length) return [];

    const keys: string[] = [];
    try {
      for (const file of params.files) {
        const body = await this.readMulterBody(file);
        if (!validateBufferMagicBytes(body, params.profile)) {
          throw new BadRequestException(
            `File type not allowed (magic bytes): ${file.originalname}`,
          );
        }

        const storageKey = buildStorageKey({
          entityType: params.entityType,
          orgId: params.orgId,
          entityId: params.entityId,
          originalFilename: file.originalname,
        });

        await this.storage.putObject({
          key: storageKey,
          body,
          contentType: file.mimetype || undefined,
          contentLength: body.length,
        });
        keys.push(storageKey);
        await this.discardMulterTemp(file);
      }
    } catch (error) {
      await Promise.all(keys.map((key) => this.storage.deleteObject(key)));
      await Promise.all(
        params.files.map((file) => this.discardMulterTemp(file)),
      );
      throw error;
    }

    return keys;
  }

  private async readMulterBody(file: Express.Multer.File): Promise<Buffer> {
    if (file.buffer != null) return file.buffer;
    const absolute = this.multerTempAbsolutePath(file);
    if (!absolute) {
      throw new BadRequestException(
        `Could not read file: ${file.originalname}`,
      );
    }
    try {
      return await fs.readFile(absolute);
    } catch {
      throw new BadRequestException(
        `Could not read file: ${file.originalname}`,
      );
    }
  }

  private multerTempAbsolutePath(file: Express.Multer.File): string | null {
    if (file.path) return file.path;
    if (file.destination && file.filename) {
      return path.join(file.destination, file.filename);
    }
    return null;
  }

  private async discardMulterTemp(file: Express.Multer.File): Promise<void> {
    const absolute = this.multerTempAbsolutePath(file);
    if (!absolute) return;
    await fs.unlink(absolute).catch(() => undefined);
  }
}
