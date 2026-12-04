import {
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class CarePlanAlignDto {
  @IsUUID()
  carePlanId: string;

  /** Built-in or custom category status key (not PENDING). */
  @IsOptional()
  @IsString()
  @MaxLength(16)
  @Matches(/^[A-Z][A-Z0-9_]{0,15}$/)
  status?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}
