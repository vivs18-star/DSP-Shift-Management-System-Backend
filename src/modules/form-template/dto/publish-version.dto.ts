import { IsOptional, IsString, MaxLength } from 'class-validator';
import { VERSION_NOTES_MAX_LENGTH } from '../utils/form-template-version.util';

export class PublishVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(VERSION_NOTES_MAX_LENGTH)
  notes?: string;
}
