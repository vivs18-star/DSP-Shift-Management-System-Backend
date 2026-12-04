import { NotFoundException } from '@nestjs/common';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'stream';
import { assertSafeStorageKey } from './storage-key.util';
import type {
  IStorageDriver,
  PutObjectInput,
  S3StorageOptions,
  SignedDownloadUrlInput,
  StorageDriverName,
} from './storage.types';

export class S3StorageService implements IStorageDriver {
  readonly driver: StorageDriverName = 's3';
  readonly bucket: string;
  private readonly client: S3Client;
  private readonly signedUrlExpiresIn: number;

  constructor(options: S3StorageOptions, client?: S3Client) {
    this.bucket = options.bucket;
    this.signedUrlExpiresIn = options.signedUrlExpiresIn;
    this.client =
      client ??
      new S3Client({
        region: options.region,
        credentials: {
          accessKeyId: options.accessKeyId,
          secretAccessKey: options.secretAccessKey,
        },
        // Presigned UploadPart URLs must not require a checksum header the browser cannot send.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const key = assertSafeStorageKey(input.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.contentLength,
        ServerSideEncryption: 'AES256',
      }),
    );
  }

  async getObjectStream(key: string): Promise<Readable> {
    const safeKey = assertSafeStorageKey(key);
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        }),
      );
      if (!result.Body) {
        throw new NotFoundException('File not found in storage');
      }
      return result.Body as Readable;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (isS3NotFound(error)) {
        throw new NotFoundException('File not found in storage');
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = assertSafeStorageKey(key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
    );
  }

  async getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string> {
    const key = assertSafeStorageKey(input.key);
    const expiresIn = input.expiresIn ?? this.signedUrlExpiresIn;
    const filename = input.filename?.replace(/[\r\n"]/g, '') || 'download';
    const contentDisposition = input.contentDisposition ?? 'inline';
    const disposition = `${contentDisposition}; filename="${encodeURIComponent(filename)}"`;

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: disposition,
      ...(input.mimeType ? { ResponseContentType: input.mimeType } : {}),
    });

    return getSignedUrl(this.client, command, { expiresIn });
  }

  async createMultipartUpload(input: {
    key: string;
    contentType?: string;
  }): Promise<string> {
    const key = assertSafeStorageKey(input.key);
    const result = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: input.contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
    if (!result.UploadId) {
      throw new Error('S3 did not return an upload id');
    }
    return result.UploadId;
  }

  async presignUploadPart(input: {
    key: string;
    uploadId: string;
    partNumber: number;
    expiresIn?: number;
  }): Promise<string> {
    const key = assertSafeStorageKey(input.key);
    const command = new UploadPartCommand({
      Bucket: this.bucket,
      Key: key,
      UploadId: input.uploadId,
      PartNumber: input.partNumber,
    });
    return getSignedUrl(this.client, command, {
      expiresIn: input.expiresIn ?? this.signedUrlExpiresIn,
    });
  }

  async completeMultipartUpload(input: {
    key: string;
    uploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }): Promise<void> {
    const key = assertSafeStorageKey(input.key);
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: input.uploadId,
        MultipartUpload: {
          Parts: input.parts.map((part) => ({
            PartNumber: part.partNumber,
            ETag: part.etag,
          })),
        },
      }),
    );
  }

  async abortMultipartUpload(input: {
    key: string;
    uploadId: string;
  }): Promise<void> {
    const key = assertSafeStorageKey(input.key);
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: input.uploadId,
      }),
    );
  }

  async headContentLength(key: string): Promise<number> {
    const safeKey = assertSafeStorageKey(key);
    const result = await this.client.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
    );
    return result.ContentLength ?? 0;
  }

  async readObjectPrefix(key: string, length: number): Promise<Buffer> {
    const safeKey = assertSafeStorageKey(key);
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
        Range: `bytes=0-${Math.max(0, length - 1)}`,
      }),
    );
    if (!result.Body) return Buffer.alloc(0);
    const bytes = await result.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = assertSafeStorageKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        }),
      );
      return true;
    } catch (error) {
      if (isS3NotFound(error)) return false;
      throw error;
    }
  }
}

function isS3NotFound(error: unknown): boolean {
  const err = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const status = err.$metadata?.httpStatusCode;
  return (
    err.name === 'NotFound' ||
    err.name === 'NoSuchKey' ||
    err.Code === 'NotFound' ||
    err.Code === 'NoSuchKey' ||
    status === 404
  );
}
