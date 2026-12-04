import {
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class AdjustPatientHoursDto {
  @IsNumber()
  @IsPositive()
  hours: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'month must be in YYYY-MM format',
  })
  month?: string;
}

export class PoolAllocationEntryDto {
  @IsString()
  poolKey: string;

  @IsNumber()
  @Min(0)
  monthlyAllocation: number;
}

export class UpsertPoolAllocationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PoolAllocationEntryDto)
  allocations: PoolAllocationEntryDto[];
}
