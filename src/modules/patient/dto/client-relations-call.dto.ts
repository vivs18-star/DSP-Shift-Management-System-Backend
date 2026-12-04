import { IsISO8601, IsOptional, IsString } from 'class-validator';

export class CreateClientRelationsCallDto {
  @IsISO8601()
  callDateTime: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  concerns?: string;
}
