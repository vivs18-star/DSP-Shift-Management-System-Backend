import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { Readable } from 'stream';
import { DiskStorageService } from './disk-storage.service';
import { S3StorageService } from './s3-storage.service';
import { resolveStorageConfig } from './storage-config';
import type {
  IStorageDriver,
  PutObjectInput,
  SignedDownloadUrlInput,
  StorageDriverName,
} from './storage.types';

/** Test-only wiring so unit tests can inject mock drivers. */
export type StorageServiceOverrides = {
  primary: IStorageDriver;
  diskFallback?: IStorageDriver;
  signedUrlExpiresIn?: number;
};

export const STORAGE_SERVICE_OVERRIDES = Symbol('STORAGE_SERVICE_OVERRIDES');

@Injectable()
export class StorageService implements IStorageDriver, OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly impl: IStorageDriver;
  private readonly disk: IStorageDriver;
  readonly driver: StorageDriverName;
  readonly signedUrlExpiresIn: number;

  constructor(
    @Optional()
    @Inject(STORAGE_SERVICE_OVERRIDES)
    overrides?: StorageServiceOverrides,
  ) {
    if (overrides) {
      this.impl = overrides.primary;
      this.disk = overrides.diskFallback ?? overrides.primary;
      this.driver = overrides.primary.driver;
      this.signedUrlExpiresIn = overrides.signedUrlExpiresIn ?? 900;
      return;
    }

    const config = resolveStorageConfig();
    this.driver = config.driver;
    this.signedUrlExpiresIn = config.s3?.signedUrlExpiresIn ?? 900;
    this.disk = new DiskStorageService(config.uploadsRoot);
    this.impl =
      config.driver === 's3' && config.s3
        ? new S3StorageService(config.s3)
        : this.disk;
  }

  onModuleInit(): void {
    if (this.impl instanceof S3StorageService) {
      this.logger.log(`File storage driver: s3 (bucket=${this.impl.bucket})`);
      return;
    }
    this.logger.log('File storage driver: disk');
  }

  putObject(input: PutObjectInput): Promise<void> {
    return this.impl.putObject(input);
  }

  async getObjectStream(key: string): Promise<Readable> {
    try {
      return await this.impl.getObjectStream(key);
    } catch (error) {
      if (this.shouldFallbackToDisk(error)) {
        return this.disk.getObjectStream(key);
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.impl.deleteObject(key);
    if (this.driver === 's3' && this.impl !== this.disk) {
      await this.disk.deleteObject(key);
    }
  }

  async getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string> {
    if (this.driver === 's3' && this.impl !== this.disk) {
      if (await this.impl.exists(input.key)) {
        return this.impl.getSignedDownloadUrl(input);
      }
      return this.disk.getSignedDownloadUrl(input);
    }
    return this.impl.getSignedDownloadUrl(input);
  }

  /** S3 driver when direct browser uploads are possible. */
  getS3(): S3StorageService | null {
    return this.impl instanceof S3StorageService ? this.impl : null;
  }

  async exists(key: string): Promise<boolean> {
    if (await this.impl.exists(key)) return true;
    if (this.driver === 's3' && this.impl !== this.disk) {
      return this.disk.exists(key);
    }
    return false;
  }

  private shouldFallbackToDisk(error: unknown): boolean {
    return (
      this.driver === 's3' &&
      this.impl !== this.disk &&
      error instanceof NotFoundException
    );
  }
}
