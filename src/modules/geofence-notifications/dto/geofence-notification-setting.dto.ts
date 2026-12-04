import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  GeofenceNotificationChannel,
  GeofenceNotificationFrequencyKind,
} from '../geofence-notification.types';

export class CreateGeofenceNotificationSettingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsArray()
  @IsUUID('4', { each: true })
  dspIds: string[];

  @IsArray()
  @IsUUID('4', { each: true })
  userIds: string[];

  @IsArray()
  @IsUUID('4', { each: true })
  groupIds: string[];

  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(GeofenceNotificationChannel, { each: true })
  channels: GeofenceNotificationChannel[];

  @IsEnum(GeofenceNotificationFrequencyKind)
  frequencyKind: GeofenceNotificationFrequencyKind;

  @ValidateIf(
    (dto: CreateGeofenceNotificationSettingDto) =>
      dto.frequencyKind === GeofenceNotificationFrequencyKind.EVERY_N_HOURS,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  intervalHours?: number;

  @ValidateIf(
    (dto: CreateGeofenceNotificationSettingDto) =>
      dto.frequencyKind === GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  timesPerDay?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateGeofenceNotificationSettingDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  dspIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  userIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  groupIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(GeofenceNotificationChannel, { each: true })
  channels?: GeofenceNotificationChannel[];

  @IsOptional()
  @IsEnum(GeofenceNotificationFrequencyKind)
  frequencyKind?: GeofenceNotificationFrequencyKind;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  intervalHours?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  timesPerDay?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class GeofenceNotificationRuleDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsUUID()
  dspId: string;

  @IsArray()
  @IsUUID('4', { each: true })
  userIds: string[];

  @IsArray()
  @IsUUID('4', { each: true })
  groupIds: string[];

  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(GeofenceNotificationChannel, { each: true })
  channels: GeofenceNotificationChannel[];

  @IsEnum(GeofenceNotificationFrequencyKind)
  frequencyKind: GeofenceNotificationFrequencyKind;

  @ValidateIf(
    (dto: GeofenceNotificationRuleDto) =>
      dto.frequencyKind === GeofenceNotificationFrequencyKind.EVERY_N_HOURS,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  intervalHours?: number;

  @ValidateIf(
    (dto: GeofenceNotificationRuleDto) =>
      dto.frequencyKind === GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  timesPerDay?: number;
}

export class ReplaceGeofenceNotificationSettingsDto {
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(GeofenceNotificationChannel, { each: true })
  channels?: GeofenceNotificationChannel[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GeofenceNotificationRuleDto)
  rules: GeofenceNotificationRuleDto[];
}
