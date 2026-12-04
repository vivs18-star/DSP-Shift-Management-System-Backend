import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateDeveloperApplicationDto {
  @ApiProperty({ maxLength: 120, example: 'Scheduling integration' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class SandboxTokenRequestDto {
  @ApiProperty({
    description: 'Sandbox API key (rg_sandbox_…) issued for the application.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  apiKey: string;
}
