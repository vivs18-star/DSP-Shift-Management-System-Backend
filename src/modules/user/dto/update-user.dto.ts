import { PartialType } from '@nestjs/mapped-types';
import { CreateUserDto } from './create-user.dto';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { GeofenceDistanceUnit } from '@common/constants/clock-out-reminder.constants';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsBoolean()
  passwordChangeOnLogin?: boolean;

  @IsOptional()
  @IsNumber()
  clockOutReminderDistanceValue?: number | null;

  @IsOptional()
  @IsEnum(GeofenceDistanceUnit)
  clockOutReminderDistanceUnit?: GeofenceDistanceUnit | null;

  @IsOptional()
  @IsNumber()
  clockOutReminderHours?: number | null;

  /** When true, clears all per-user clock-out reminder overrides. */
  @IsOptional()
  @IsBoolean()
  clearClockOutReminderOverride?: boolean;
}

export interface IUser extends UpdateUserDto {
  resetPassToken: string | null;
  loginOtpToken?: string | null;
  resetOtpFailedAttempts?: number;
  resetOtpLockUntil?: Date | null;
  loginOtpFailedAttempts?: number;
  loginOtpLockUntil?: Date | null;
  twoFactorEnabled?: boolean;
  mustChangePassword?: boolean;
  activatedAt?: Date | null;
  clearClockOutReminderOverride?: boolean;
}
