import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum DspMatchMode {
  NORMAL = 'NORMAL',
  EMERGENCY = 'EMERGENCY',
}

export class SearchDspMatchDto {
  @IsEnum(DspMatchMode)
  mode: DspMatchMode;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  county?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

export type DspMatchSourceType = 'DSP' | 'POTENTIAL_DSP';

export type DspMatchResultItem = {
  sourceType: DspMatchSourceType;
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  county: string | null;
  state: string | null;
  distanceMiles: number | null;
  distanceLabel: string | null;
  acceptingNewClients: boolean | null;
  emergencyShiftCoverage: boolean;
  matchedCriteria: string[];
};

export type DspMatchSearchResponse = {
  mode: DspMatchMode;
  address: string;
  county: string | null;
  state: string | null;
  latitude: number;
  longitude: number;
  clientId: string | null;
  results: DspMatchResultItem[];
};
