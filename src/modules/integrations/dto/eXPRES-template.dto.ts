import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export const eXPRES_CLASSIFICATIONS = [
  'NA',
  'ZC',
  'ZE',
  'R3',
  'RB',
  'WE',
  'WD',
] as const;

export class CreateeXPRESTemplateDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsOptional()
  @IsObject()
  fieldMappings?: Record<string, string>;

  @IsOptional()
  @IsArray()
  columnLayout?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsBoolean()
  displayOnBilling?: boolean;
}

export class UpdateeXPRESTemplateDto extends PartialType(
  CreateeXPRESTemplateDto,
) {
  @IsOptional()
  @IsBoolean()
  clearFile?: boolean;
}

export class CreateeXPRESDestinationMappingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  destinationField: string;

  @IsString()
  @IsIn(eXPRES_CLASSIFICATIONS)
  externalValue: string;
}

export class UpdateeXPRESDestinationMappingDto extends PartialType(
  CreateeXPRESDestinationMappingDto,
) {}

export class ListeXPRESTemplatesQueryDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['true', 'false', true, false])
  archived?: string | boolean;
}
