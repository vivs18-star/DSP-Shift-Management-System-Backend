import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { NotificationTemplateChannel } from '../notification-template.types';
import type { NotificationTemplateContentByChannel } from '../notification-template.types';

export class CreateNotificationTemplateDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsEnum(NotificationTemplateChannel)
  channel?: NotificationTemplateChannel;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(NotificationTemplateChannel, { each: true })
  channels?: NotificationTemplateChannel[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string | null;

  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsObject()
  contentByChannel?: NotificationTemplateContentByChannel;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateNotificationTemplateDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsEnum(NotificationTemplateChannel)
  channel?: NotificationTemplateChannel;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(NotificationTemplateChannel, { each: true })
  channels?: NotificationTemplateChannel[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string | null;

  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsObject()
  contentByChannel?: NotificationTemplateContentByChannel;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateNotificationTemplateStatusDto {
  @IsBoolean()
  isActive: boolean;
}
