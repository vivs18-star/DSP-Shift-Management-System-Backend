import { IsOptional, IsString, IsUUID } from 'class-validator';

export class ExtractShiftFormDto {
  @IsUUID()
  clientId!: string;

  @IsOptional()
  @IsString()
  timezone?: string;
}
