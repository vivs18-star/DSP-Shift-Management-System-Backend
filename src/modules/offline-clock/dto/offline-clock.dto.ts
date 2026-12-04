import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  OfflineClockAction,
  OfflineClockEventStatus,
  OfflineLocationSource,
} from '../entities/offline-clock-event.entity';

export const OFFLINE_CLOCK_SYNC_MAX_EVENTS = 100;

export class OfflineClockLocationDto {
  @ApiProperty({ description: 'Latitude when the action was captured' })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @ApiProperty({ description: 'Longitude when the action was captured' })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @ApiPropertyOptional({ description: 'Horizontal accuracy in meters' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  accuracyMeters?: number;

  @ApiPropertyOptional({ description: 'When the device obtained this fix' })
  @IsOptional()
  @IsDateString()
  capturedAt?: string;

  @ApiPropertyOptional({ enum: OfflineLocationSource })
  @IsOptional()
  @IsEnum(OfflineLocationSource)
  source?: OfflineLocationSource;
}

export class OfflineClockEventDto {
  @ApiProperty({
    description:
      'Device-generated UUID for this queued action. Re-sending the same id is a no-op.',
  })
  @IsUUID()
  clientEventId: string;

  @ApiProperty({ enum: OfflineClockAction })
  @IsEnum(OfflineClockAction)
  action: OfflineClockAction;

  @ApiPropertyOptional({
    description: 'Cached shift (visit) the action belongs to, when known.',
  })
  @IsOptional()
  @IsUUID()
  visitId?: string;

  @ApiPropertyOptional({
    description: 'Client the action is for. Required when visitId is absent.',
  })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiProperty({ description: 'Device time of the action (ISO 8601).' })
  @IsDateString()
  deviceCapturedAt: string;

  @ApiPropertyOptional({ description: 'IANA timezone of the device.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  deviceTimezone?: string;

  @ApiPropertyOptional({
    type: OfflineClockLocationDto,
    description: 'Omit when the device had no location fix.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => OfflineClockLocationDto)
  location?: OfflineClockLocationDto;

  @ApiPropertyOptional({
    description: 'Why no location was available (e.g. PERMISSION_DENIED).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  locationUnavailableReason?: string;
}

export class OfflineClockSyncDto {
  @ApiProperty({ type: [OfflineClockEventDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(OFFLINE_CLOCK_SYNC_MAX_EVENTS)
  @ValidateNested({ each: true })
  @Type(() => OfflineClockEventDto)
  events: OfflineClockEventDto[];
}

export class OfflineCacheQueryDto {
  @ApiPropertyOptional({
    description: 'How many days of upcoming shifts to include (1-31).',
    default: 7,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
  days?: number;
}

export class OfflineClockEventListQueryDto {
  @ApiPropertyOptional({ enum: OfflineClockEventStatus })
  @IsOptional()
  @IsEnum(OfflineClockEventStatus)
  status?: OfflineClockEventStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  dspId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  visitId?: string;
}

export const OFFLINE_CLOCK_REVIEW_DECISIONS = [
  OfflineClockEventStatus.VALIDATED,
  OfflineClockEventStatus.REJECTED,
] as const;

export class ReviewOfflineClockEventDto {
  @ApiProperty({ enum: [...OFFLINE_CLOCK_REVIEW_DECISIONS] })
  @IsIn(OFFLINE_CLOCK_REVIEW_DECISIONS)
  decision: (typeof OFFLINE_CLOCK_REVIEW_DECISIONS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
