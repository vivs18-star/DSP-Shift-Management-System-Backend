import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const TIME_HH_MM = /^([01]\d|2[0-3]):([0-5]\d)(:([0-5]\d))?$/;

export class CreateBlackoutTimeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reason: string;

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek: number[];

  @IsString()
  @Matches(TIME_HH_MM, { message: 'startTime must be HH:mm or HH:mm:ss' })
  startTime: string;

  @IsString()
  @Matches(TIME_HH_MM, { message: 'endTime must be HH:mm or HH:mm:ss' })
  endTime: string;

  @IsBoolean()
  applyToAllClients: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  @ArrayMaxSize(500)
  clientIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  counties?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  cities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  schools?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBlackoutTimeDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reason?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsString()
  @Matches(TIME_HH_MM, { message: 'startTime must be HH:mm or HH:mm:ss' })
  startTime?: string;

  @IsOptional()
  @IsString()
  @Matches(TIME_HH_MM, { message: 'endTime must be HH:mm or HH:mm:ss' })
  endTime?: string;

  @IsOptional()
  @IsBoolean()
  applyToAllClients?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  @ArrayMaxSize(500)
  clientIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  counties?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  cities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  schools?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBlackoutExceptionDto {
  @IsUUID()
  blackoutId: string;

  @IsUUID()
  clientId: string;

  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  explanation: string;
}

export class DenyBlackoutExceptionDto {
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  denialReason: string;
}

export class CheckBlackoutDto {
  @IsUUID()
  clientId: string;

  @IsOptional()
  @IsDateString()
  at?: string;
}
