import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { FILES_UPLOAD_MAX_BYTES } from '../admin-files-upload.storage';
import { UploadAdminFileDto } from './upload-admin-file.dto';

export class DirectUploadFileDto {
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  originalFilename: string;

  @IsInt()
  @Min(1)
  @Max(FILES_UPLOAD_MAX_BYTES)
  byteSize: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  mimeType?: string;
}

export class InitDirectUploadDto extends UploadAdminFileDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => DirectUploadFileDto)
  files: DirectUploadFileDto[];
}

export class CompletedUploadPartDto {
  @IsInt()
  @Min(1)
  @Max(10000)
  partNumber: number;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  etag: string;
}

export class CompleteDirectUploadFileDto {
  @IsString()
  @MinLength(1)
  token: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => CompletedUploadPartDto)
  parts: CompletedUploadPartDto[];
}

export class CompleteDirectUploadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => CompleteDirectUploadFileDto)
  files: CompleteDirectUploadFileDto[];
}

export class AbortDirectUploadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @IsString({ each: true })
  tokens: string[];
}
