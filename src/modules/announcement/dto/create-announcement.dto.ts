import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AnnouncementPriority } from '../entities/announcement.entity';
import { CreateLinkedEventDto } from '@modules/events/dto/create-linked-event.dto';

export class CreateAnnouncementDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsNotEmpty()
  body: string;

  @IsOptional()
  @IsEnum(AnnouncementPriority)
  priority?: AnnouncementPriority;

  /** Org-wide broadcast. When true, userIds/roleIds/groupIds are ignored. */
  @IsOptional()
  @IsBoolean()
  targetAllUsers?: boolean;

  /** Optional image file id from admin Files upload (SYSTEM binding). */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('4')
  imageFileId?: string | null;

  /** Optional expiration; DSP feed excludes announcements after this time. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsDateString()
  expiresAt?: string | null;

  /** When true, targeted DSPs must acknowledge via captive popup before continuing. */
  @IsOptional()
  @IsBoolean()
  requireAcknowledgement?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayUnique()
  userIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayUnique()
  roleIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayUnique()
  groupIds?: string[];

  /** When provided, also creates a calendar event with the same audience. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateLinkedEventDto)
  linkedEvent?: CreateLinkedEventDto;
}
