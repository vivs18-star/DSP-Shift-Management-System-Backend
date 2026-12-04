import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  Min,
} from 'class-validator';
import { RemainingHoursAlertFrequencyKind } from '../remaining-hours-alert.types';

export class UpsertRemainingHoursAlertSettingDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @Type(() => Number)
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  warningThresholds: number[];

  @IsEnum(RemainingHoursAlertFrequencyKind)
  frequencyKind: RemainingHoursAlertFrequencyKind;

  @IsOptional()
  @IsInt()
  @IsPositive()
  intervalHours?: number | null;

  @IsOptional()
  @IsInt()
  @IsPositive()
  timesPerDay?: number | null;
}
