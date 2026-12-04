import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  HumanReviewItemType,
  HumanReviewPriority,
  HumanReviewStatus,
} from '../entities/human-review-item.entity';

export class CreateHumanReviewItemDto {
  @IsEnum(HumanReviewItemType)
  itemType: HumanReviewItemType;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  sourceType: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;

  @IsOptional()
  @IsEnum(HumanReviewPriority)
  priority?: HumanReviewPriority;

  @IsOptional()
  @IsUUID()
  assignedToId?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;
}

export class ListHumanReviewItemsDto {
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
  @IsString()
  sortColumn?: string;

  @IsOptional()
  @IsString()
  sortOrder?: string;

  @IsOptional()
  @IsEnum(HumanReviewStatus)
  status?: HumanReviewStatus;

  /** When `true`, only items still waiting for a decision. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  openOnly?: boolean;

  @IsOptional()
  @IsEnum(HumanReviewItemType)
  itemType?: HumanReviewItemType;

  @IsOptional()
  @IsEnum(HumanReviewPriority)
  priority?: HumanReviewPriority;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @IsUUID()
  assignedToId?: string;

  /** When `true`, only items assigned to the caller. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  mine?: boolean;

  /** When `true`, only items nobody is assigned to. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  unassigned?: boolean;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class AssignHumanReviewItemDto {
  /** Reviewer to assign; omit or send null to unassign. */
  @IsOptional()
  @IsUUID()
  assigneeId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class HumanReviewNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class BulkHumanReviewDecisionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
