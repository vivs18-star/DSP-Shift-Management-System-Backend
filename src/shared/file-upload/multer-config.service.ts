import { Injectable } from '@nestjs/common';
import {
  MulterModuleOptions,
  MulterOptionsFactory,
} from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import {
  createMemoryOrDiskMulterOptions,
  VISIT_PHOTO_MAX_BYTES,
} from '@shared/storage';

const visitDiskStorage = diskStorage({
  destination: (_req, _file, cb) => {
    const uploadPath = join(process.cwd(), 'uploads', 'others');
    if (!existsSync(uploadPath)) {
      mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = extname(file.originalname);
    cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
  },
});

@Injectable()
export class MulterConfigService implements MulterOptionsFactory {
  createMulterOptions(): MulterModuleOptions {
    return createMemoryOrDiskMulterOptions({
      diskStorage: visitDiskStorage,
      maxFileBytes: VISIT_PHOTO_MAX_BYTES,
    });
  }
}

/** Shared visit/shift photo multer options (memory when S3). */
export function createVisitPhotoMulterOptions() {
  return createMemoryOrDiskMulterOptions({
    diskStorage: visitDiskStorage,
    maxFileBytes: VISIT_PHOTO_MAX_BYTES,
  });
}
