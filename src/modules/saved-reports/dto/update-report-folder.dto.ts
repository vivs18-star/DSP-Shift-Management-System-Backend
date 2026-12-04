import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateReportFolderDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  sortOrder?: number;
}
