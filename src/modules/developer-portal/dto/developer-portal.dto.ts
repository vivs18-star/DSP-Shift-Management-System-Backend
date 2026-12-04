import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PortalRole, PortalUserStatus } from '../developer-portal.constants';

const PASSWORD_COMPLEXITY_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@#$!%*?&])[A-Za-z\d@#$!%*?&]/;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class PortalRegisterDto {
  @ApiProperty()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ minLength: 12 })
  @IsString()
  @MinLength(12, { message: 'Password must be at least 12 characters long' })
  @MaxLength(128)
  @Matches(PASSWORD_COMPLEXITY_REGEX, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character',
  })
  password: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  lastName?: string;

  /** Existing RiverGrand organization (customer) id the account belongs to. */
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  orgId: string;
}

export class PortalLoginDto {
  @ApiProperty()
  @Transform(trimString)
  @IsEmail()
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class PortalUserStatusDto {
  @ApiProperty({ enum: [PortalUserStatus.ENABLED, PortalUserStatus.DISABLED] })
  @IsEnum(PortalUserStatus)
  status: PortalUserStatus;
}

export class PortalUserRoleDto {
  @ApiProperty({ enum: PortalRole })
  @IsEnum(PortalRole)
  role: PortalRole;
}

export class PortalUsersQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orgId?: string;

  @ApiPropertyOptional({ enum: PortalUserStatus })
  @IsOptional()
  @IsEnum(PortalUserStatus)
  status?: PortalUserStatus;
}
