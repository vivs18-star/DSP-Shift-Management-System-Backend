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
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  OfflineSyncActionType,
  OfflineSyncComplianceStatus,
  OfflineSyncResolution,
  OfflineSyncStatus,
} from '../entities/offline-sync-action.entity';

export const OFFLINE_SYNC_MAX_BATCH = 100;

export class SubmitOfflineActionDto {
  @ApiProperty({
    description:
      'Device-generated UUID of this action. Re-sending the same id never applies it twice.',
  })
  @IsUUID()
  actionId: string;

  @ApiProperty({ enum: OfflineSyncActionType })
  @IsEnum(OfflineSyncActionType)
  actionType: OfflineSyncActionType;

  @ApiProperty({ description: 'When the action happened on the device (ISO).' })
  @IsDateString()
  clientRecordedAt: string;

  @ApiPropertyOptional({
    description: 'Server visit id, when the visit already exists on the server.',
  })
  @IsOptional()
  @IsUUID()
  visitId?: string;

  @ApiPropertyOptional({
    description:
      'actionId of the offline CLOCK_IN that created the visit, when the visit was started offline.',
  })
  @IsOptional()
  @IsUUID()
  visitActionId?: string;

  @ApiProperty({
    description:
      'CLOCK_IN: { clientId, occurredAt, latitude?, longitude?, address?, serviceType? }. ' +
      'CLOCK_OUT: { occurredAt }. BREAK: { type: LUNCH|BREAK|ADMIN, startedAt, endedAt, start/end lat/long? }. ' +
      'INCIDENT: { details, occurredAt?, defaultOccurredAt?, location?, originalLocation? }.',
    type: Object,
  })
  @IsObject()
  payload: Record<string, unknown>;
}

export class SubmitOfflineActionsDto {
  @ApiProperty({ type: [SubmitOfflineActionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(OFFLINE_SYNC_MAX_BATCH)
  @ValidateNested({ each: true })
  @Type(() => SubmitOfflineActionDto)
  actions: SubmitOfflineActionDto[];
}

export class ListOfflineActionsQueryDto {
  @ApiPropertyOptional({ enum: OfflineSyncStatus })
  @IsOptional()
  @IsEnum(OfflineSyncStatus)
  status?: OfflineSyncStatus;

  @ApiPropertyOptional({ enum: OfflineSyncComplianceStatus })
  @IsOptional()
  @IsEnum(OfflineSyncComplianceStatus)
  complianceStatus?: OfflineSyncComplianceStatus;

  @ApiPropertyOptional({ enum: OfflineSyncActionType })
  @IsOptional()
  @IsEnum(OfflineSyncActionType)
  actionType?: OfflineSyncActionType;

  @ApiPropertyOptional({ description: 'Filter by submitting user (reviewers only).' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class ResolveOfflineActionDto {
  @ApiProperty({
    enum: OfflineSyncResolution,
    description:
      'KEEP_SERVER discards the offline action; KEEP_CLIENT applies it over the conflicting server value.',
  })
  @IsEnum(OfflineSyncResolution)
  resolution: OfflineSyncResolution;

  @ApiProperty({ description: 'Why this resolution was chosen (audited).' })
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  note: string;
}

export class ConfirmOfflineComplianceDto {
  @ApiProperty({
    enum: [
      OfflineSyncComplianceStatus.CONFIRMED,
      OfflineSyncComplianceStatus.REJECTED,
    ],
  })
  @IsIn([
    OfflineSyncComplianceStatus.CONFIRMED,
    OfflineSyncComplianceStatus.REJECTED,
  ])
  decision:
    | OfflineSyncComplianceStatus.CONFIRMED
    | OfflineSyncComplianceStatus.REJECTED;

  @ApiPropertyOptional({
    description: 'EVV / payer reference or review note (audited).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
