import 'dotenv/config';
import * as fs from 'fs/promises';
import * as path from 'path';

import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';

import { AppModule } from '../app.module';
import { resolveStorageDriver } from '../shared/storage/storage-config';
import { legacyUploadPathToStorageKey } from '../shared/storage/storage-path.util';
import { StorageService } from '../shared/storage/storage.service';

type FileRow = {
  id: string;
  storage_path: string;
  mime_type: string | null;
};

type VisitRow = {
  id: string;
  file_paths: string[] | null;
};

type ChatRow = {
  id: string;
  file_url: string;
};

function uploadsRoot(): string {
  return path.join(process.cwd(), 'uploads');
}

async function readLocalFile(storagePath: string): Promise<Buffer | null> {
  const key =
    legacyUploadPathToStorageKey(storagePath) ??
    storagePath.replace(/^\/+/, '');
  const absolute = path.join(uploadsRoot(), ...key.split('/'));
  try {
    return await fs.readFile(absolute);
  } catch {
    return null;
  }
}

async function migrateFilesTable(
  pg: Client,
  storage: StorageService,
  dryRun: boolean,
): Promise<number> {
  const result = await pg.query<FileRow>(
    `SELECT id, storage_path, mime_type
     FROM files
     WHERE deleted_at IS NULL
       AND storage_path NOT LIKE 'client/%'
       AND storage_path NOT LIKE 'dsp/%'
       AND storage_path NOT LIKE 'shift/%'
       AND storage_path NOT LIKE 'chat/%'
       AND storage_path NOT LIKE 'files/%'
       AND storage_path NOT LIKE 'form-submissions/%'
       AND storage_path NOT LIKE 'users/%'
       AND storage_path NOT LIKE 'care-coordinators/%'`,
  );

  let migrated = 0;
  for (const row of result.rows) {
    const legacyKey = legacyUploadPathToStorageKey(row.storage_path);
    const key = legacyKey ?? row.storage_path;
    if (!(await readLocalFile(row.storage_path))) continue;

    if (dryRun) {
      console.log(`[dry-run] files ${row.id} -> ${key}`);
      migrated += 1;
      continue;
    }

    const body = await readLocalFile(row.storage_path);
    if (!body?.length) continue;

    if (await storage.exists(key)) {
      await pg.query(`UPDATE files SET storage_path = $1 WHERE id = $2`, [
        key,
        row.id,
      ]);
      migrated += 1;
      continue;
    }

    await storage.putObject({
      key,
      body,
      contentType: row.mime_type ?? undefined,
      contentLength: body.length,
    });
    await pg.query(`UPDATE files SET storage_path = $1 WHERE id = $2`, [
      key,
      row.id,
    ]);
    migrated += 1;
  }

  return migrated;
}

async function migrateVisitPaths(pg: Client, dryRun: boolean): Promise<number> {
  const result = await pg.query<VisitRow>(
    `SELECT id, file_paths FROM visits WHERE file_paths IS NOT NULL`,
  );

  let migrated = 0;
  for (const row of result.rows) {
    const paths = row.file_paths ?? [];
    let changed = false;
    const next = paths.map((stored: string) => {
      const key = legacyUploadPathToStorageKey(stored);
      if (!key) return stored;
      changed = true;
      return key;
    });
    if (!changed) continue;

    if (dryRun) {
      console.log(`[dry-run] visit ${row.id} file_paths updated`);
    } else {
      await pg.query(`UPDATE visits SET file_paths = $1 WHERE id = $2`, [
        next,
        row.id,
      ]);
    }
    migrated += 1;
  }

  return migrated;
}

async function migrateChatAttachments(
  pg: Client,
  dryRun: boolean,
): Promise<number> {
  const result = await pg.query<ChatRow>(
    `SELECT id, file_url
     FROM chat_message_attachments
     WHERE deleted_at IS NULL
       AND file_url LIKE '/uploads/chat/%'`,
  );

  let migrated = 0;
  for (const row of result.rows) {
    const key = legacyUploadPathToStorageKey(row.file_url);
    if (!key) continue;

    if (dryRun) {
      console.log(`[dry-run] chat attachment ${row.id} -> ${key}`);
    } else {
      await pg.query(
        `UPDATE chat_message_attachments SET file_url = $1 WHERE id = $2`,
        [key, row.id],
      );
    }
    migrated += 1;
  }

  return migrated;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (resolveStorageDriver() !== 's3') {
    console.error(
      'STORAGE_DRIVER must be s3 to migrate blobs. Use --dry-run to inspect rows only.',
    );
    if (!dryRun) process.exit(1);
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const storage = app.get(StorageService);
  const pg = new Client({ connectionString: databaseUrl });
  await pg.connect();

  try {
    const files = await migrateFilesTable(pg, storage, dryRun);
    const visits = await migrateVisitPaths(pg, dryRun);
    const chat = await migrateChatAttachments(pg, dryRun);
    console.log(
      `Migration complete (${dryRun ? 'dry-run' : 'applied'}): files=${files}, visits=${visits}, chat=${chat}`,
    );
  } finally {
    await pg.end();
    await app.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
