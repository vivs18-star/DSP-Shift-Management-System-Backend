import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { VERSION_NOTES_MAX_LENGTH } from '@modules/form-template/utils/form-template-version.util';
import { FormTemplateTargetAudience } from '@modules/form-template/entities/form-template.entity';
import type { FormTemplateSchema } from '@modules/form-template/form-template.types';

export class UpdateVersionDto {
  @IsOptional()
  @IsObject()
  @Type(() => Object)
  draftSchema?: FormTemplateSchema;

  @IsOptional()
  @IsString()
  @MaxLength(VERSION_NOTES_MAX_LENGTH)
  notes?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  userRoles?: string[];

  @IsOptional()
  @IsEnum(FormTemplateTargetAudience)
  targetAudience?: FormTemplateTargetAudience;

  @IsOptional()
  @IsBoolean()
  targetAllEntities?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  targetEntityIds?: string[];
}
