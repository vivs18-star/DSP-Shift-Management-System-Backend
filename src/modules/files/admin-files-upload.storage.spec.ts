import { memoryStorage } from 'multer';
import {
  createAdminFilesMulterOptions,
  FILES_UPLOAD_MAX_BYTES,
} from './admin-files-upload.storage';

describe('createAdminFilesMulterOptions', () => {
  const original = process.env.STORAGE_DRIVER;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.STORAGE_DRIVER;
    } else {
      process.env.STORAGE_DRIVER = original;
    }
  });

  it('caps uploads at 50MB', () => {
    process.env.STORAGE_DRIVER = 'disk';
    expect(createAdminFilesMulterOptions().limits.fileSize).toBe(
      FILES_UPLOAD_MAX_BYTES,
    );
    expect(FILES_UPLOAD_MAX_BYTES).toBe(50 * 1024 * 1024);
  });

  it('uses memory storage when STORAGE_DRIVER=s3', () => {
    process.env.STORAGE_DRIVER = 's3';
    const memory = memoryStorage();
    const opts = createAdminFilesMulterOptions();
    expect(Object.getPrototypeOf(opts.storage)).toBe(
      Object.getPrototypeOf(memory),
    );
  });

  it('uses disk storage when STORAGE_DRIVER is not s3', () => {
    process.env.STORAGE_DRIVER = 'disk';
    const memory = memoryStorage();
    const opts = createAdminFilesMulterOptions();
    expect(Object.getPrototypeOf(opts.storage)).not.toBe(
      Object.getPrototypeOf(memory),
    );
  });
});
