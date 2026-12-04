import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';
import { createMemoryOrDiskStorage } from '@shared/storage';
import { resolveAdminMultipartDestinationDir } from '@modules/files/upload-destination.util';

/** Training videos regularly exceed the admin files 50MB cap. */
export const TRAINING_HUB_UPLOAD_MAX_BYTES = 500 * 1024 * 1024;

const trainingHubStorage = multer.diskStorage({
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

export function createTrainingHubMulterOptions(): {
  storage: multer.StorageEngine;
  limits: { fileSize: number };
} {
  return {
    storage: createMemoryOrDiskStorage(trainingHubStorage),
    limits: { fileSize: TRAINING_HUB_UPLOAD_MAX_BYTES },
  };
}
