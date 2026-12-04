import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  TrainingContentCategory,
  TrainingContentType,
} from '../entities/training-content.entity';

export class CreateTrainingContentDto {
  @IsEnum(TrainingContentType)
  contentType!: TrainingContentType;

  @IsEnum(TrainingContentCategory)
  category!: TrainingContentCategory;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @IsString()
  @IsNotEmpty()
  shortDescription!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayUnique()
  audienceRoles?: string[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  ownerName!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayUnique()
  keywords?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86_400)
  durationSeconds?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  launchPath?: string | null;

  @IsOptional()
  @ValidateIf(
    (_, value) => value !== null && value !== undefined && value !== '',
  )
  @IsUrl({ require_protocol: true, protocols: ['https'] })
  @MaxLength(2000)
  externalUrl?: string | null;

  @IsOptional()
  @IsBoolean()
  allowDownload?: boolean;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('4')
  assetFileId?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID('4')
  captionFileId?: string | null;
}
