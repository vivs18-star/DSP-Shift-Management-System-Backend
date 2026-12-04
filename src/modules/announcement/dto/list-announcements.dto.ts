import { IsEnum, IsNumberString, IsOptional, IsString } from 'class-validator';
import { AnnouncementPriority } from '../entities/announcement.entity';

export class ListAnnouncementsDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(AnnouncementPriority)
  priority?: AnnouncementPriority;
}
