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
import {
  FormTemplateTargetAudience,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';
import type { FormTemplateSchema } from '@modules/form-template/form-template.types';

export class CreateFormTemplateDto {
  @IsString()
  @MaxLength(255)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID('4')
  folderId?: string;

  @IsOptional()
  @IsEnum(FormTemplateType)
  templateType?: FormTemplateType;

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

  @IsOptional()
  @IsObject()
  @Type(() => Object)
  draftSchema?: FormTemplateSchema;
}
