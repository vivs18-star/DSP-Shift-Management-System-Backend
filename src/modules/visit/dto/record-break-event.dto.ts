import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsUUID,
} from 'class-validator';
import {
  OFFLINE_BREAK_ACTIONS,
  type OfflineBreakAction,
} from '../offline-break.util';

export class RecordBreakEventDto {
  @ApiProperty({ enum: OFFLINE_BREAK_ACTIONS })
  @IsIn(OFFLINE_BREAK_ACTIONS)
  action: OfflineBreakAction;

  @ApiPropertyOptional({
    description:
      'Device-generated UUID for an event queued offline. Re-sending the same id returns the original receipt.',
  })
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;

  @ApiPropertyOptional({
    description:
      'When the DSP tapped break start/end on the device. Defaults to server time.',
  })
  @IsOptional()
  @IsDateString()
  clientCapturedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;
}
