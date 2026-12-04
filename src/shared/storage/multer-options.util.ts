import { memoryStorage } from 'multer';
import type { StorageEngine } from 'multer';
import { resolveStorageDriver } from './storage-config';

export const VISIT_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const CHAT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export function createMemoryOrDiskMulterOptions(params: {
  diskStorage: StorageEngine;
  maxFileBytes: number;
}): {
  storage: StorageEngine;
  limits: { fileSize: number };
} {
  return {
    storage:
      resolveStorageDriver() === 's3' ? memoryStorage() : params.diskStorage,
    limits: { fileSize: params.maxFileBytes },
  };
}

export function createMemoryOrDiskStorage(
  diskStorage: StorageEngine,
): StorageEngine {
  return resolveStorageDriver() === 's3' ? memoryStorage() : diskStorage;
}
