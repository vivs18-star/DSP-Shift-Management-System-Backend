import { NotFoundException } from '@nestjs/common';
import { Readable } from 'stream';
import { StorageService } from './storage.service';
import type { IStorageDriver } from './storage.types';

function mockDriver(
  driver: IStorageDriver['driver'],
): jest.Mocked<IStorageDriver> {
  return {
    driver,
    putObject: jest.fn(),
    getObjectStream: jest.fn(),
    deleteObject: jest.fn(),
    getSignedDownloadUrl: jest.fn(),
    exists: jest.fn(),
  };
}

describe('StorageService disk fallback', () => {
  const s3 = mockDriver('s3');
  const disk = mockDriver('disk');
  let storage: StorageService;

  beforeEach(() => {
    jest.clearAllMocks();
    storage = new StorageService({
      primary: s3,
      diskFallback: disk,
      signedUrlExpiresIn: 600,
    });
  });

  it('exposes the configured signed URL TTL', () => {
    expect(storage.signedUrlExpiresIn).toBe(600);
    expect(storage.driver).toBe('s3');
  });

  it('streams from disk when S3 GetObject is missing', async () => {
    const diskStream = Readable.from([Buffer.from('legacy')]);
    s3.getObjectStream.mockRejectedValue(
      new NotFoundException('File not found in storage'),
    );
    disk.getObjectStream.mockResolvedValue(diskStream);

    await expect(storage.getObjectStream('client/org/old.pdf')).resolves.toBe(
      diskStream,
    );
  });

  it('does not swallow non-not-found S3 errors', async () => {
    s3.getObjectStream.mockRejectedValue(new Error('network'));
    await expect(
      storage.getObjectStream('client/org/file.pdf'),
    ).rejects.toThrow('network');
    expect(s3.getObjectStream.mock.calls).toHaveLength(1);
    expect(disk.getObjectStream.mock.calls).toHaveLength(0);
  });

  it('signs from S3 when the object exists there', async () => {
    s3.exists.mockResolvedValue(true);
    s3.getSignedDownloadUrl.mockResolvedValue('https://s3.example/signed');

    await expect(
      storage.getSignedDownloadUrl({ key: 'client/org/file.pdf' }),
    ).resolves.toBe('https://s3.example/signed');
    expect(disk.getSignedDownloadUrl.mock.calls).toHaveLength(0);
  });

  it('falls back to a disk URL when the S3 object is missing', async () => {
    s3.exists.mockResolvedValue(false);
    disk.getSignedDownloadUrl.mockResolvedValue('/uploads/client/org/old.pdf');

    await expect(
      storage.getSignedDownloadUrl({ key: 'client/org/old.pdf' }),
    ).resolves.toBe('/uploads/client/org/old.pdf');
  });

  it('exists is true when the object is only on disk', async () => {
    s3.exists.mockResolvedValue(false);
    disk.exists.mockResolvedValue(true);
    await expect(storage.exists('client/org/old.pdf')).resolves.toBe(true);
  });

  it('deletes from S3 and disk so leftover local blobs are removed', async () => {
    s3.deleteObject.mockResolvedValue(undefined);
    disk.deleteObject.mockResolvedValue(undefined);
    await storage.deleteObject('client/org/file.pdf');
    expect(s3.deleteObject.mock.calls).toEqual([['client/org/file.pdf']]);
    expect(disk.deleteObject.mock.calls).toEqual([['client/org/file.pdf']]);
  });

  it('puts only on the primary driver', async () => {
    s3.putObject.mockResolvedValue(undefined);
    await storage.putObject({
      key: 'client/org/file.pdf',
      body: Buffer.from('pdf'),
    });
    expect(s3.putObject.mock.calls).toHaveLength(1);
    expect(disk.putObject.mock.calls).toHaveLength(0);
  });
});
