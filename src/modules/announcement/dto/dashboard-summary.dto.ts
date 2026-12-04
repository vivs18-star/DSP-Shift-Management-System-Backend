import { IsNumberString, IsOptional } from 'class-validator';

export class DashboardSummaryDto {
  @IsOptional()
  @IsNumberString()
  limit?: string;
}
