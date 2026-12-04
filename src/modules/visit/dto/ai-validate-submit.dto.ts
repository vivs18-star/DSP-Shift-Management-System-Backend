import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class AiValidateSubmitDto {
  @IsOptional()
  @IsString()
  notes?: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    return value === 'true' || value === true;
  })
  @IsOptional()
  @IsBoolean()
  attestation?: boolean;

  @IsOptional()
  @IsString()
  attestationName?: string;
}
