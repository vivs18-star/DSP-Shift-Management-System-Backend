import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';
import { createMemoryOrDiskStorage } from '@shared/storage';

import { resolveUserProfileUploadDir } from '@modules/files/upload-destination.util';

export const USER_PROFILE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

const userProfileDiskStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = resolveUserProfileUploadDir(req);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

/** Memory when STORAGE_DRIVER=s3; disk otherwise. */
export const userProfileImageStorage = createMemoryOrDiskStorage(
  userProfileDiskStorage,
);

export function createUserProfileImageMulterOptions(): {
  storage: multer.StorageEngine;
  limits: { fileSize: number };
} {
  return {
    storage: userProfileImageStorage,
    limits: { fileSize: USER_PROFILE_IMAGE_MAX_BYTES },
  };
}
