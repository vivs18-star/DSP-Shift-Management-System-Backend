import { IsEnum, IsNumberString, IsOptional, IsString } from 'class-validator';
import {
  TrainingContentCategory,
  TrainingContentStatus,
  TrainingContentType,
} from '../entities/training-content.entity';

export class ListTrainingContentDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsEnum(TrainingContentType)
  contentType?: TrainingContentType;

  @IsOptional()
  @IsEnum(TrainingContentCategory)
  category?: TrainingContentCategory;

  @IsOptional()
  @IsEnum(TrainingContentStatus)
  status?: TrainingContentStatus;
}
