import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class SaveDashboardQuickActionPreferencesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(512, { each: true })
  disabledPaths: string[];
}
