import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';

export class BulkUpsertItemDto {
  @IsUUID()
  id: string;

  @IsUUID()
  snapshotId: string;

  @IsUUID()
  visitId: string;

  @IsUUID()
  clientId: string;

  @IsUUID()
  sourceLabelKey: string;

  @IsString()
  @IsNotEmpty()
  label: string;

  @IsEnum(CarePlanFrequencyKind)
  frequencyKind: CarePlanFrequencyKind;

  @IsOptional()
  @IsNumber()
  @Min(1)
  intervalHours?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  timesPerDay?: number;

  /** Required (integer >= 1) when frequencyKind is EVERY_X_DAYS. */
  @ValidateIf(
    (o: BulkUpsertItemDto) =>
      o.frequencyKind === CarePlanFrequencyKind.EVERY_X_DAYS ||
      o.intervalDays != null,
  )
  @IsInt()
  @Min(1)
  @Max(365)
  intervalDays?: number;

  /** Optional for WEEKLY: 0 = Sunday … 6 = Saturday. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number | null;

  @IsBoolean()
  commentRequired: boolean;

  @IsOptional()
  @IsBoolean()
  timeRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  commentHelpText?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  timeHelpText?: string | null;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  categoryColor?: string | null;

  @IsString()
  @MaxLength(16)
  @Matches(/^[A-Z][A-Z0-9_]{0,15}$/)
  status: string;

  @IsOptional()
  @IsDateString()
  completedAt?: string;

  @IsOptional()
  @IsUUID()
  completedByUserId?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsObject()
  aiFlags?: Record<string, unknown> | null;

  @IsDateString()
  clientUpdatedAt: string;
}

export class BulkUpsertSnapshotDto {
  @IsUUID()
  id: string;

  @IsUUID()
  visitId: string;

  @IsUUID()
  clientId: string;

  @IsString()
  @IsNotEmpty()
  sourceCarePlanLabelsHash: string;

  @IsOptional()
  @IsString()
  sourceCarePlanVersion?: string;

  /**
   * Section summaries for categories with "One Summary for Entire Section",
   * keyed by category key (e.g. { CHECKLIST: 'Helped with ...' }). Merged into
   * the stored map; a null or blank value clears that category's summary.
   */
  @IsOptional()
  @IsObject()
  sectionSummaries?: Record<string, string | null>;

  @IsArray()
  @ArrayMinSize(0)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BulkUpsertItemDto)
  items: BulkUpsertItemDto[];
}
