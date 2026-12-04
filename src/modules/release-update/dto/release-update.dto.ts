import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
  ArrayMinSize,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReleaseUpdateCategory } from '../entities/release-update.entity';

export class ReleaseUpdateItemDto {
  @IsOptional()
  @IsUUID('4')
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  summary: string;

  @IsEnum(ReleaseUpdateCategory)
  category: ReleaseUpdateCategory;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  module?: string | null;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2000)
  videoUrl?: string | null;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2000)
  docsUrl?: string | null;
}

export class CreateReleaseDto {
  @IsString()
  @Matches(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, {
    message: 'version must be a semantic version such as 1.2.0',
  })
  @MaxLength(50)
  version: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string | null;

  @IsDateString()
  releasedAt: string;

  @IsOptional()
  @IsBoolean()
  targetAllUsers?: boolean;

  @ValidateIf((dto: CreateReleaseDto) => dto.targetAllUsers === false)
  @IsArray()
  @ArrayMinSize(1, {
    message: 'Select at least one role when targeting specific roles',
  })
  @IsUUID('4', { each: true })
  @ArrayUnique()
  roleIds?: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReleaseUpdateItemDto)
  updates: ReleaseUpdateItemDto[];
}

export class UpdateReleaseDto extends CreateReleaseDto {}

export class ListReleasesAdminDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsEnum(ReleaseUpdateCategory)
  category?: ReleaseUpdateCategory;
}

export class MarkReleaseUpdateViewedDto {
  @IsOptional()
  @IsBoolean()
  watched?: boolean;
}

export class DismissReleaseUpdatesDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayUnique()
  releaseIds?: string[];
}
