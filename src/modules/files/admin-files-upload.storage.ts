import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';
import { createMemoryOrDiskStorage } from '@shared/storage';

import { resolveAdminMultipartDestinationDir } from './upload-destination.util';

export const FILES_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

export const adminFilesStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = resolveAdminMultipartDestinationDir(req);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

/** Memory when STORAGE_DRIVER=s3; disk otherwise. 50MB cap on both. */
export function createAdminFilesMulterOptions(): {
  storage: multer.StorageEngine;
  limits: { fileSize: number };
} {
  return {
    storage: createMemoryOrDiskStorage(adminFilesStorage),
    limits: { fileSize: FILES_UPLOAD_MAX_BYTES },
  };
}

/** @deprecated Use createAdminFilesMulterOptions().storage */
export function resolveAdminFilesStorage(): multer.StorageEngine {
  return createAdminFilesMulterOptions().storage;
}
