import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateSelfProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\+\d{1,4}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Phone number must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code> <3-digits>-<3-digits>-<4-digits>',
  })
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  county?: string;
}
