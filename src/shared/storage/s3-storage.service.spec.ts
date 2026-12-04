import { Readable } from 'stream';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { S3StorageService } from './s3-storage.service';
import type { S3StorageOptions } from './storage.types';

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(),
}));

const options: S3StorageOptions = {
  region: 'us-west-2',
  bucket: 'rivergrand-files-testing-133458266866',
  accessKeyId: 'AKIATEST',
  secretAccessKey: 'secret',
  signedUrlExpiresIn: 900,
};

describe('S3StorageService', () => {
  const send = jest.fn();
  const client = { send } as unknown as S3Client;
  let storage: S3StorageService;

  beforeEach(() => {
    send.mockReset();
    (getSignedUrl as jest.Mock).mockReset();
    storage = new S3StorageService(options, client);
  });

  it('puts an object with SSE-S3', async () => {
    send.mockResolvedValue({});
    await storage.putObject({
      key: 'client/org/file.pdf',
      body: Buffer.from('pdf'),
      contentType: 'application/pdf',
    });

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: options.bucket,
      Key: 'client/org/file.pdf',
      ContentType: 'application/pdf',
      ServerSideEncryption: 'AES256',
    });
  });

  it('returns a signed download URL', async () => {
    (getSignedUrl as jest.Mock).mockResolvedValue(
      'https://s3.amazonaws.com/signed',
    );

    const url = await storage.getSignedDownloadUrl({
      key: 'client/org/file.pdf',
      filename: 'Care Plan.pdf',
      mimeType: 'application/pdf',
    });

    expect(url).toBe('https://s3.amazonaws.com/signed');
    expect(getSignedUrl).toHaveBeenCalledWith(
      client,
      expect.any(GetObjectCommand),
      { expiresIn: 900 },
    );
    const command = (getSignedUrl as jest.Mock).mock
      .calls[0][1] as GetObjectCommand;
    expect(command.input.ResponseContentDisposition).toMatch(
      /^inline; filename="/,
    );
    expect(command.input.ResponseContentDisposition).toContain(
      'Care%20Plan.pdf',
    );
    expect(command.input.ResponseContentType).toBe('application/pdf');
  });

  it('honors a custom signed URL TTL', async () => {
    (getSignedUrl as jest.Mock).mockResolvedValue(
      'https://s3.amazonaws.com/signed',
    );
    await storage.getSignedDownloadUrl({
      key: 'client/org/file.pdf',
      expiresIn: 60,
    });
    expect(getSignedUrl).toHaveBeenCalledWith(
      client,
      expect.any(GetObjectCommand),
      { expiresIn: 60 },
    );
  });

  it('deletes an object', async () => {
    send.mockResolvedValue({});
    await storage.deleteObject('client/org/file.pdf');
    const command = send.mock.calls[0][0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input.Bucket).toBe(options.bucket);
    expect(command.input.Key).toBe('client/org/file.pdf');
  });

  it('maps missing GetObject to NotFoundException', async () => {
    send.mockRejectedValue(
      Object.assign(new Error('missing'), {
        name: 'NoSuchKey',
        $metadata: { httpStatusCode: 404 },
      }),
    );
    await expect(
      storage.getObjectStream('client/org/missing.pdf'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns a stream from GetObject', async () => {
    const body = Readable.from([Buffer.from('ok')]);
    send.mockResolvedValue({ Body: body });
    const stream = await storage.getObjectStream('client/org/file.pdf');
    expect(stream).toBe(body);
    expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
  });

  it('exists uses HeadObject', async () => {
    send.mockResolvedValue({});
    expect(await storage.exists('client/org/file.pdf')).toBe(true);
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);

    send.mockRejectedValue(
      Object.assign(new Error('missing'), { name: 'NotFound' }),
    );
    expect(await storage.exists('client/org/missing.pdf')).toBe(false);
  });

  it('treats an empty GetObject body as not found', async () => {
    send.mockResolvedValue({ Body: undefined });
    await expect(
      storage.getObjectStream('client/org/empty.pdf'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('can sign with attachment Content-Disposition', async () => {
    (getSignedUrl as jest.Mock).mockResolvedValue(
      'https://s3.amazonaws.com/signed',
    );
    await storage.getSignedDownloadUrl({
      key: 'client/org/file.pdf',
      filename: 'Care Plan.pdf',
      contentDisposition: 'attachment',
    });
    const command = (getSignedUrl as jest.Mock).mock
      .calls[0][1] as GetObjectCommand;
    expect(command.input.ResponseContentDisposition).toMatch(/^attachment;/);
  });

  it('rejects path-traversal keys before calling S3', async () => {
    await expect(
      storage.putObject({ key: '../secret', body: Buffer.from('x') }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(send).not.toHaveBeenCalled();
  });
});
