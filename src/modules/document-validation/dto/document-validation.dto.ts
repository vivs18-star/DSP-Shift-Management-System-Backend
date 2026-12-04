import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DocumentValidationReviewDecision,
  DocumentValidationReviewStatus,
  DocumentValidationRunKind,
} from '../document-validation.types';

export class ListDocumentValidationFindingsQueryDto {
  @IsOptional()
  @IsEnum(DocumentValidationReviewStatus)
  status?: DocumentValidationReviewStatus;

  @IsOptional()
  @IsUUID()
  runId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;
}

export class ListDocumentValidationRunsQueryDto {
  @IsOptional()
  @IsEnum(DocumentValidationRunKind)
  kind?: DocumentValidationRunKind;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;
}

export class ReviewDocumentValidationFindingDto {
  @IsEnum(DocumentValidationReviewDecision)
  decision: DocumentValidationReviewDecision;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class StartDocumentValidationBotRunDto {
  /** Check every current file, not only recent uploads. */
  @IsOptional()
  @IsBoolean()
  fullHistory?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  lookbackDays?: number;
}

export class StartDocumentValidationAiAuditDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  sampleSize?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  lookbackDays?: number;
}
