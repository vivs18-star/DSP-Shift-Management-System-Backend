import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import type { ShiftFormExtractionResponse } from '@modules/ai-assist/shift-summary.types';

class ShiftFormExtractionBodyDto {
  @IsString()
  schema_version!: '2.0';

  @IsUUID()
  dsp_id!: string;

  @IsUUID()
  client_id!: string;

  @IsObject()
  summary!: ShiftFormExtractionResponse['summary'];

  @IsObject({ each: true })
  fields!: ShiftFormExtractionResponse['fields'];

  /** Bedrock token/latency metadata from extract — ignored on create-visit. */
  @IsOptional()
  @IsObject()
  usage?: ShiftFormExtractionResponse['usage'];
}

export class CreateVisitFromShiftFormDto {
  @IsUUID()
  clientId!: string;

  @ValidateNested()
  @Type(() => ShiftFormExtractionBodyDto)
  extraction!: ShiftFormExtractionResponse;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  serviceType?: string;

  @IsOptional()
  @IsObject()
  overrides?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  confirmReviewRequired?: boolean;
}
