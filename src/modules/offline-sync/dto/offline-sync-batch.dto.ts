import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const OFFLINE_SYNC_ITEM_TYPES = [
  'BREAK_START',
  'BREAK_END',
  'INCIDENT_REPORT',
] as const;

export type OfflineSyncItemType = (typeof OFFLINE_SYNC_ITEM_TYPES)[number];

export const OFFLINE_SYNC_MAX_ITEMS = 100;

/** One item from the device's offline queue. */
export class OfflineSyncItemDto {
  @ApiProperty({ enum: OFFLINE_SYNC_ITEM_TYPES })
  @IsIn(OFFLINE_SYNC_ITEM_TYPES)
  type: OfflineSyncItemType;

  @ApiProperty({
    description:
      'Device-generated UUID of the queued item. Re-sending it is safe: the original result comes back as `duplicate`.',
  })
  @IsUUID()
  clientRequestId: string;

  @ApiProperty({ description: 'Shift (visit) the item belongs to.' })
  @IsUUID()
  visitId: string;

  @ApiPropertyOptional({
    description: 'When the item was captured on the device.',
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

  // Incident report fields (type INCIDENT_REPORT)

  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  @IsOptional()
  @IsDateString()
  defaultOccurredAt?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  originalLocation?: string;

  @ValidateIf((o: OfflineSyncItemDto) => o.type === 'INCIDENT_REPORT')
  @IsString()
  @MinLength(1)
  details?: string;
}

export class OfflineSyncBatchDto {
  @ApiProperty({
    type: [OfflineSyncItemDto],
    description: `Queued items in the order they were captured (at most ${OFFLINE_SYNC_MAX_ITEMS}).`,
  })
  @IsArray()
  @ArrayMaxSize(OFFLINE_SYNC_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => OfflineSyncItemDto)
  items: OfflineSyncItemDto[];
}
