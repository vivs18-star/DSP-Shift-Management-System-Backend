import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { EmailAlertFrequencyType } from '../email-alert.types';
import type { EmailAlertFrequencyConfig } from '../email-alert.types';

export class CreateEmailAlertDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsUUID()
  templateId?: string | null;

  @IsString()
  @MaxLength(200)
  subject: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualUserIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualRoleIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualTagIds?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsEnum(EmailAlertFrequencyType)
  frequencyType?: EmailAlertFrequencyType;

  @IsOptional()
  @IsObject()
  frequencyConfig?: EmailAlertFrequencyConfig;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Low hours threshold cannot be negative' })
  lowHoursThreshold?: number | null;
}

export class UpdateEmailAlertDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsUUID()
  templateId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualUserIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualRoleIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualTagIds?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsEnum(EmailAlertFrequencyType)
  frequencyType?: EmailAlertFrequencyType;

  @IsOptional()
  @IsObject()
  frequencyConfig?: EmailAlertFrequencyConfig;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Low hours threshold cannot be negative' })
  lowHoursThreshold?: number | null;
}

export class UpdateEmailAlertStatusDto {
  @IsBoolean()
  isActive: boolean;
}

export class UpdateHardCodedEmailAlertDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  manualUserIds?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
