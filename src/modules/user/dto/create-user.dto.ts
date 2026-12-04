import {
  IsEmail,
  IsBoolean,
  IsEnum,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  Matches,
  IsArray,
  ValidateNested,
  IsIn,
  IsDateString,
} from 'class-validator';
import { IsNotFutureDateString } from '@common/validators/is-not-future-date-string.validator';
import { plainToInstance, Transform, Type } from 'class-transformer';
import { AuthProvider } from '../entities/user.entity';
import { UserStatus } from '@common/constants';
import { UserStateCountyDto } from './user-state-county.dto';
import { UpsertCareAvailabilityDto } from '@modules/care-availability/dto/upsert-care-availability.dto';

export class CreateUserDto {
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  allowOneToTwoCare?: boolean;

  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\+\d{1,3}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Phone number must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code>-<3-digits>-<3-digits>-<4-digits> (e.g., +1 123-456-7890 or +1-123-456-7890)',
  })
  phone: string;

  @IsOptional()
  clientIds?: string[] | string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  zipCode?: string;

  /** Legacy flat fields; may exceed 100 chars when derived from `stateCounties`. DB columns are `text`. */
  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  county?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserStateCountyDto)
  stateCounties?: UserStateCountyDto[];

  @IsString()
  @IsOptional()
  password?: string;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsEnum(AuthProvider)
  @IsNotEmpty()
  authProvider: AuthProvider;

  // Role slug - accepts system roles (DSP, CARE_COORDINATOR, ADMIN, SUPERADMIN)
  // or custom role slugs. Validated against database in service layer.
  @IsString()
  @IsNotEmpty()
  role: string;

  /** DSP profile — ignored for non-DSP roles in the service layer. */
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER'])
  gender?: string;

  /** ISO date (YYYY-MM-DD). DSP profile only. */
  @IsOptional()
  @IsDateString()
  @IsNotFutureDateString({
    message: 'Date of birth cannot be in the future',
  })
  dateOfBirth?: string;

  @IsOptional()
  @IsUUID()
  profileImageFileId?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown => {
    if (typeof value !== 'string' || value.length === 0) return value;
    try {
      const parsed = JSON.parse(value) as unknown;
      // @Type runs before @Transform, so build the DTO (and nested
      // selections) here or class-validator rejects a plain object.
      return parsed !== null && typeof parsed === 'object'
        ? plainToInstance(UpsertCareAvailabilityDto, parsed)
        : parsed;
    } catch {
      // Leave the raw string so ValidateNested rejects it with a 400.
      return value;
    }
  })
  @ValidateNested()
  @Type(() => UpsertCareAvailabilityDto)
  careAvailability?: UpsertCareAvailabilityDto;
}
