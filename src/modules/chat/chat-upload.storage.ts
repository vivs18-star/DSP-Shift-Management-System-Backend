import multer, { diskStorage } from 'multer';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import {
  CHAT_ATTACHMENT_MAX_BYTES,
  createMemoryOrDiskMulterOptions,
} from '@shared/storage';

const chatDiskStorage = diskStorage({
  destination: (_req, _file, cb) => {
    const uploadPath = join(process.cwd(), 'uploads', 'chat');
    if (!existsSync(uploadPath)) {
      mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = extname(file.originalname);
    cb(null, `chat-${uniqueSuffix}${ext}`);
  },
});

export function createChatAttachmentMulterOptions(): {
  storage: multer.StorageEngine;
  limits: { fileSize: number };
} {
  return createMemoryOrDiskMulterOptions({
    diskStorage: chatDiskStorage,
    maxFileBytes: CHAT_ATTACHMENT_MAX_BYTES,
  });
}
