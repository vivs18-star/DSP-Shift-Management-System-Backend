import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  PREFERRED_LANGUAGES,
  type PreferredLanguage,
} from '@common/constants/preferred-language';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SynthesizeTrainingTtsDto {
  /**
   * Trimmed before validation, so empty or whitespace-only text is refused
   * with 400 before any call to the speech provider (issue #1289).
   */
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'text should not be empty' })
  @MaxLength(4000)
  text: string;

  /** Narrator voice; defaults to `female` when omitted. */
  @IsOptional()
  @IsIn(['female', 'male'])
  gender?: 'female' | 'male';

  @IsOptional()
  @IsIn(PREFERRED_LANGUAGES)
  language?: PreferredLanguage;
}
