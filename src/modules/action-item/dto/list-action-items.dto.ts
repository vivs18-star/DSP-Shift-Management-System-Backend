import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsNumberString,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { AlertDisplayGroup } from '../alert-display-group.config';
import {
  AlertType,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemType,
  DSPTaskType,
  TaskSource,
} from '../entities/action-item.entity';

export class ListActionItemsDto {
  @IsOptional()
  @IsNumberString()
  page?: string;

  @IsOptional()
  @IsNumberString()
  limit?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  sortColumn?: string;

  @IsOptional()
  @IsString()
  sortOrder?: string;

  @IsOptional()
  @IsEnum(ActionItemType)
  type?: ActionItemType;

  @IsOptional()
  @IsEnum(AlertType)
  alertType?: AlertType;

  @IsOptional()
  @IsEnum(AlertDisplayGroup)
  alertGroup?: AlertDisplayGroup;

  @IsOptional()
  @IsEnum(ActionItemStatus)
  status?: ActionItemStatus;

  @IsOptional()
  @IsEnum(ActionItemPriority)
  priority?: ActionItemPriority;

  @IsOptional()
  @IsEnum(DSPTaskType)
  taskType?: DSPTaskType;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  requiresVerification?: boolean;

  @IsOptional()
  @IsUUID()
  verifierId?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsUUID()
  dspId?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  assignedToId?: string;

  @IsOptional()
  @IsEnum(TaskSource)
  taskSource?: TaskSource;

  @IsOptional()
  @IsString()
  taskKey?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  all?: boolean;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  relatedType?: string;

  @IsOptional()
  @IsString()
  relatedName?: string;

  @IsOptional()
  @IsString()
  assignedType?: string;

  @IsOptional()
  @IsString()
  assignedName?: string;
}
