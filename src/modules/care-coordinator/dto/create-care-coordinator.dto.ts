import {
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Matches,
} from 'class-validator';

export const CARE_COORDINATOR_TYPES = [
  'CARE_SUPPORT',
  'CUSTODIAL',
  'CLINICAL',
  'ADMINISTRATIVE',
  'SUPER_DSP',
] as const;

export class CreateCareCoordinatorDto {
  @IsString()
  @MaxLength(255)
  firstName: string;

  @IsString()
  @MaxLength(255)
  lastName: string;

  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Matches(/^\+\d{1,3}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Phone number must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code>-<3-digits>-<3-digits>-<4-digits> (e.g., +1 123-456-7890 or +1-123-456-7890)',
  })
  phone: string;

  @IsIn(CARE_COORDINATOR_TYPES)
  type: (typeof CARE_COORDINATOR_TYPES)[number];

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  zipCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  state: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  county?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  clientIds?: string[];

  @IsOptional()
  @IsUUID()
  userId?: string;
}
