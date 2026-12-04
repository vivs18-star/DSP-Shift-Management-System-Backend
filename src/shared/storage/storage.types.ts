import type { Readable } from 'stream';

export type StorageDriverName = 'disk' | 's3';

export type PutObjectInput = {
  key: string;
  body: Buffer | Uint8Array | Readable;
  contentType?: string;
  contentLength?: number;
};

export type SignedDownloadUrlInput = {
  key: string;
  filename?: string;
  mimeType?: string;
  expiresIn?: number;
  contentDisposition?: 'inline' | 'attachment';
};

export type S3StorageOptions = {
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  signedUrlExpiresIn: number;
};

export type ResolvedStorageConfig = {
  driver: StorageDriverName;
  uploadsRoot: string;
  s3?: S3StorageOptions;
};

export interface IStorageDriver {
  readonly driver: StorageDriverName;
  putObject(input: PutObjectInput): Promise<void>;
  getObjectStream(key: string): Promise<Readable>;
  deleteObject(key: string): Promise<void>;
  getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string>;
  exists(key: string): Promise<boolean>;
}
