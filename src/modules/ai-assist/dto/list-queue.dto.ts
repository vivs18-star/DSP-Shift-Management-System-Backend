import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  AiSuggestionConfidence,
  AiSuggestionStatus,
  AiSuggestionType,
} from '../entities/ai-suggestion.entity';

const INCIDENT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export class ListAiQueueDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(AiSuggestionStatus)
  status?: AiSuggestionStatus;

  @IsOptional()
  @IsEnum(AiSuggestionConfidence)
  confidence?: AiSuggestionConfidence;

  @IsOptional()
  @IsUUID()
  dspId?: string;

  @IsOptional()
  @IsEnum(AiSuggestionType)
  suggestionType?: AiSuggestionType;

  @IsOptional()
  @IsIn(INCIDENT_SEVERITIES)
  severity?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  sortBy?: string = 'createdAt';

  @IsOptional()
  @IsString()
  sortOrder?: 'ASC' | 'DESC' = 'DESC';
}
