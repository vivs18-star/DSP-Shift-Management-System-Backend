import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestLiveSupportDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;
}
