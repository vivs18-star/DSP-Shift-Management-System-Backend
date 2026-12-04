import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const AI_NOTE_REVIEW_MAX_LENGTH = 20_000;

export class AiNoteReviewDto {
  @ApiProperty({
    description:
      'The DSP note text currently in the editor. It is only reviewed, never saved.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(AI_NOTE_REVIEW_MAX_LENGTH)
  notes: string;
}

export interface AiNoteReviewResult {
  /** The note exactly as sent by the DSP (never modified). */
  originalNotes: string;
  /** Optional grammar & clarity rewrite; null when no improvement was suggested. */
  suggestion: string | null;
  hasSuggestion: boolean;
}
