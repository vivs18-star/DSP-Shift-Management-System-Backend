import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class AvailabilityIntervalDto {
  @IsString()
  startTime: string;

  @IsString()
  endTime: string;
}

export class AvailabilityDayDto {
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @IsBoolean()
  isActive: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AvailabilityIntervalDto)
  intervals?: AvailabilityIntervalDto[];
}

export class UpsertDspAvailabilityDto {
  @IsUUID()
  dspId: string;

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsDateString()
  endDate?: string | null;

  @IsArray()
  @ArrayMinSize(7)
  @ValidateNested({ each: true })
  @Type(() => AvailabilityDayDto)
  days: AvailabilityDayDto[];

  @IsOptional()
  @IsArray()
  @IsDateString({}, { each: true })
  excludeDates?: string[];
}
