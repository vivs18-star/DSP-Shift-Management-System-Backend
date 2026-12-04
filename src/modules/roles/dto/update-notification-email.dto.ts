import {
  IsString,
  IsEmail,
  IsBoolean,
  IsOptional,
  MaxLength,
} from 'class-validator';

export class UpdateNotificationEmailDto {
  @IsEmail({}, { message: 'Please enter a valid email address' })
  @IsOptional()
  @MaxLength(255)
  email?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
