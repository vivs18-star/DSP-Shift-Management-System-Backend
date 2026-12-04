import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AdminDashboardWidgetKey,
  AdminDashboardWidgetSpan,
} from '../constants/admin-dashboard-widgets';

export class DashboardWidgetPlacementDto {
  @IsEnum(AdminDashboardWidgetKey)
  key: AdminDashboardWidgetKey;

  @IsInt()
  @Min(0)
  order: number;

  @IsOptional()
  @IsEnum(AdminDashboardWidgetSpan)
  span?: AdminDashboardWidgetSpan;
}

export class SaveDashboardLayoutDto {
  @IsArray()
  @ArrayMinSize(0)
  @ValidateNested({ each: true })
  @Type(() => DashboardWidgetPlacementDto)
  widgets: DashboardWidgetPlacementDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(512, { each: true })
  disabledQuickActionPaths?: string[];
}
