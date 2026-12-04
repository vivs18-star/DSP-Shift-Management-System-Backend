import { Global, Module } from '@nestjs/common';
import { MediaUploadService } from './media-upload.service';
import { StorageService } from './storage.service';

@Global()
@Module({
  providers: [StorageService, MediaUploadService],
  exports: [StorageService, MediaUploadService],
})
export class StorageModule {}
