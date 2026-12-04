import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsDateString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UploadAdminFileDto {
  @IsEnum(FileRelatedEntityType)
  relatedEntityType: FileRelatedEntityType;

  @ValidateIf(
    (o: UploadAdminFileDto) =>
      o.relatedEntityType !== FileRelatedEntityType.SYSTEM,
  )
  @IsUUID()
  relatedEntityId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  systemRecordName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  documentType?: string;

  @IsOptional()
  @IsUUID()
  clientFileTypeId?: string;

  @IsOptional()
  @IsDateString()
  effectiveDate?: string;

  @IsOptional()
  @IsDateString()
  expirationDate?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  tags?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;
}
