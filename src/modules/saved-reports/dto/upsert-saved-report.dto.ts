import { Type } from 'class-transformer';
import {
  Allow,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  REPORT_SOURCE_KEYS,
  type ReportSourceKey,
} from '../report-definition';

class ReportColumnDto {
  @IsString()
  key: string;

  @IsOptional()
  @IsString()
  label?: string;
}

class ReportFilterDto {
  @IsString()
  field: string;

  @IsIn(['in', 'eq', 'between', 'contains'])
  op: 'in' | 'eq' | 'between' | 'contains';

  @Allow()
  value: unknown;
}

class ReportSortDto {
  @IsString()
  field: string;

  @IsIn(['asc', 'desc'])
  dir: 'asc' | 'desc';
}

export class ReportDefinitionDto {
  /** Dataset to report on; defaults to SHIFTS when omitted. */
  @IsOptional()
  @IsIn([...REPORT_SOURCE_KEYS])
  source?: ReportSourceKey;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReportColumnDto)
  columns: ReportColumnDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReportFilterDto)
  filters?: ReportFilterDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReportSortDto)
  sort?: ReportSortDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  groupBy?: string[];

  @IsOptional()
  @IsString()
  search?: string;
}

export class UpsertSavedReportDto {
  @IsOptional()
  @IsUUID('4')
  folderId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ReportDefinitionDto)
  definition?: ReportDefinitionDto;

  @IsOptional()
  @IsBoolean()
  showOnDashboard?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  dashboardColumnKeys?: string[];
}

export class PreviewReportDto {
  @IsObject()
  @ValidateNested()
  @Type(() => ReportDefinitionDto)
  definition: ReportDefinitionDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  all?: boolean;
}

export class ShareSavedReportDto {
  @IsArray()
  @IsUUID('4', { each: true })
  userIds: string[];

  @IsArray()
  @IsUUID('4', { each: true })
  roleIds: string[];
}
