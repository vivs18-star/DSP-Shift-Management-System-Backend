import {
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class NotificationBuilderOptionsQueryDto {
  @IsString()
  @MaxLength(50)
  module: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  field?: string;
}

export class UpsertNotificationTemplateAvailabilityDto {
  @IsString()
  @MaxLength(50)
  module: string;

  @IsString()
  @MaxLength(100)
  section: string;

  @IsString()
  @MaxLength(100)
  field: string;

  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  templateIds: string[];
}
