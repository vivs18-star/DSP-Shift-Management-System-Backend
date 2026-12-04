import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DiskStorageService } from './disk-storage.service';

async function readToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (typeof chunk === 'string') {
      chunks.push(Buffer.from(chunk));
    } else {
      chunks.push(Buffer.from(chunk as Uint8Array));
    }
  }
  return Buffer.concat(chunks);
}

describe('DiskStorageService', () => {
  let root: string;
  let storage: DiskStorageService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'rg-storage-'));
    storage = new DiskStorageService(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('puts, reads, and deletes an object', async () => {
    const key = 'client/org/file.txt';
    await storage.putObject({
      key,
      body: Buffer.from('hello'),
      contentType: 'text/plain',
    });

    expect(await storage.exists(key)).toBe(true);
    expect(await storage.getSignedDownloadUrl({ key })).toBe(
      '/uploads/client/org/file.txt',
    );

    const stream = await storage.getObjectStream(key);
    expect((await readToBuffer(stream)).toString()).toBe('hello');

    await storage.deleteObject(key);
    expect(await storage.exists(key)).toBe(false);
  });

  it('writes a readable stream body', async () => {
    const key = 'dsp/org/stream.bin';
    await storage.putObject({
      key,
      body: Readable.from([Buffer.from('abc')]),
    });
    expect(await storage.exists(key)).toBe(true);
  });

  it('treats missing deletes as success', async () => {
    await expect(
      storage.deleteObject('missing/file.txt'),
    ).resolves.toBeUndefined();
  });

  it('rejects traversal keys', async () => {
    await expect(
      storage.putObject({ key: '../escape.txt', body: Buffer.from('x') }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws not found for missing reads', async () => {
    await expect(
      storage.getObjectStream('nope/file.txt'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
