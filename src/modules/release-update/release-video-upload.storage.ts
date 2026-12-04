import * as fs from 'fs';
import * as path from 'path';
import multer from 'multer';
import { createMemoryOrDiskMulterOptions } from '@shared/storage';

export const RELEASE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

const releaseVideoDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(process.cwd(), 'uploads', 'tmp', 'release-updates');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

export function createReleaseVideoMulterOptions() {
  return createMemoryOrDiskMulterOptions({
    diskStorage: releaseVideoDiskStorage,
    maxFileBytes: RELEASE_VIDEO_MAX_BYTES,
  });
}
