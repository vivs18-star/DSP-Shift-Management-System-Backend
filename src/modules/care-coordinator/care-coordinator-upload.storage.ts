import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';
import { createMemoryOrDiskStorage } from '@shared/storage';

import { resolveCareCoordinatorUploadDir } from '@modules/files/upload-destination.util';

export const CARE_COORDINATOR_FILE_MAX_BYTES = 50 * 1024 * 1024;

const careCoordinatorDiskStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const coordinatorId = (req.params as { id?: string }).id;
    const dir = resolveCareCoordinatorUploadDir(req, coordinatorId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

export const careCoordinatorFilesStorage = createMemoryOrDiskStorage(
  careCoordinatorDiskStorage,
);

export function createCareCoordinatorFilesMulterOptions(): {
  storage: multer.StorageEngine;
  limits: { fileSize: number };
} {
  return {
    storage: careCoordinatorFilesStorage,
    limits: { fileSize: CARE_COORDINATOR_FILE_MAX_BYTES },
  };
}
