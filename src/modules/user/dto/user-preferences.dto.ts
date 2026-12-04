import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PREFERRED_LANGUAGES } from '@common/constants';

export const UI_SCALE_VALUES = [100, 110, 125, 150, 175, 200] as const;
export type UiScaleValue = (typeof UI_SCALE_VALUES)[number];

export const PREFERRED_COMMUNICATION_METHODS = [
  'email',
  'text',
  'phone_call',
] as const;
export type PreferredCommunicationMethod =
  (typeof PREFERRED_COMMUNICATION_METHODS)[number];

export class UpdateNotificationPreferencesDto {
  @IsBoolean()
  shiftReminders: boolean;

  @IsBoolean()
  messages: boolean;

  @IsBoolean()
  actionCenter: boolean;

  @IsBoolean()
  forms: boolean;
}

export class UpdateSecuritySettingsDto {
  @IsBoolean()
  twoFactorEnabled: boolean;
}

export class UpdateLanguagePreferenceDto {
  @IsIn(PREFERRED_LANGUAGES)
  preferredLanguage: (typeof PREFERRED_LANGUAGES)[number];
}

export class UpdateDisplayPreferencesDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  preferredTimezone?: string;

  @IsOptional()
  @IsIn(UI_SCALE_VALUES)
  uiScaleDesktop?: UiScaleValue;

  @IsOptional()
  @IsIn(UI_SCALE_VALUES)
  uiScaleMobile?: UiScaleValue;
}

export class CompleteWelcomePreferencesDto {
  @IsIn(PREFERRED_LANGUAGES)
  preferredLanguage: (typeof PREFERRED_LANGUAGES)[number];

  @IsOptional()
  @IsIn(UI_SCALE_VALUES)
  uiScaleDesktop?: UiScaleValue;

  @IsOptional()
  @IsIn(UI_SCALE_VALUES)
  uiScaleMobile?: UiScaleValue;
}

export class UpdateCommunicationPreferencesDto {
  @IsIn(PREFERRED_COMMUNICATION_METHODS)
  preferredCommunicationMethod: PreferredCommunicationMethod;

  @ValidateIf(
    (o: UpdateCommunicationPreferencesDto) =>
      o.preferredCommunicationMethod === 'email',
  )
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(150)
  email?: string;

  @ValidateIf(
    (o: UpdateCommunicationPreferencesDto) =>
      o.preferredCommunicationMethod === 'text' ||
      o.preferredCommunicationMethod === 'phone_call',
  )
  @IsString()
  @IsNotEmpty()
  @Matches(/^\+\d{1,4}[- ]\d{3}-\d{3}-\d{4}$/, {
    message:
      'Phone number must be in the format +<country-code> <3-digits>-<3-digits>-<4-digits> or +<country-code> <3-digits>-<3-digits>-<4-digits>',
  })
  phone?: string;
}
