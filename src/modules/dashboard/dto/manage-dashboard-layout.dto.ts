import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AdminDashboardLayoutScope } from '../entities/admin-dashboard-layout.entity';
import { DashboardWidgetPlacementDto } from './save-dashboard-layout.dto';

export class GetManagedDashboardLayoutQueryDto {
  @IsEnum(AdminDashboardLayoutScope)
  scope: AdminDashboardLayoutScope;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  scopeKey: string;
}

export class SaveManagedRoleDashboardLayoutDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  roleSlug: string;

  @IsArray()
  @ArrayMinSize(0)
  @ValidateNested({ each: true })
  @Type(() => DashboardWidgetPlacementDto)
  widgets: DashboardWidgetPlacementDto[];
}

export class SaveManagedUserDashboardLayoutDto {
  @IsUUID()
  userId: string;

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
