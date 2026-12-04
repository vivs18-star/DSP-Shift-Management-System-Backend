import { BadRequestException, NotFoundException } from '@nestjs/common';
import { createReadStream, createWriteStream, constants } from 'fs';
import { access, mkdir, unlink, writeFile } from 'fs/promises';
import { dirname } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import {
  assertSafeStorageKey,
  resolveAbsoluteStoragePath,
} from './storage-key.util';
import type {
  IStorageDriver,
  PutObjectInput,
  SignedDownloadUrlInput,
  StorageDriverName,
} from './storage.types';

export class DiskStorageService implements IStorageDriver {
  readonly driver: StorageDriverName = 'disk';

  constructor(private readonly uploadsRoot: string) {}

  async putObject(input: PutObjectInput): Promise<void> {
    const absolute = resolveAbsoluteStoragePath(this.uploadsRoot, input.key);
    await mkdir(dirname(absolute), { recursive: true });

    if (Buffer.isBuffer(input.body) || input.body instanceof Uint8Array) {
      await writeFile(absolute, input.body);
      return;
    }

    await pipeline(input.body, createWriteStream(absolute));
  }

  async getObjectStream(key: string): Promise<Readable> {
    const absolute = resolveAbsoluteStoragePath(this.uploadsRoot, key);
    try {
      await access(absolute, constants.R_OK);
    } catch {
      throw new NotFoundException('File not found on disk');
    }
    return createReadStream(absolute);
  }

  async deleteObject(key: string): Promise<void> {
    const absolute = resolveAbsoluteStoragePath(this.uploadsRoot, key);
    try {
      await unlink(absolute);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return;
      throw error;
    }
  }

  async getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string> {
    const safe = assertSafeStorageKey(input.key);
    if (!(await this.exists(safe))) {
      throw new NotFoundException('File not found on disk');
    }
    const encoded = safe.split('/').map(encodeURIComponent).join('/');
    return `/uploads/${encoded}`;
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(
        resolveAbsoluteStoragePath(this.uploadsRoot, key),
        constants.R_OK,
      );
      return true;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      return false;
    }
  }
}
