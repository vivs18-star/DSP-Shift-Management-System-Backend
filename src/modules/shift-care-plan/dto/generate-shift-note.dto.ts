import { IsEnum, IsOptional, IsString } from 'class-validator';

export enum ShiftNoteGenerateMode {
  REWRITE = 'rewrite',
  APPEND = 'append',
}

export class GenerateShiftNoteDto {
  @IsOptional()
  @IsEnum(ShiftNoteGenerateMode)
  mode?: ShiftNoteGenerateMode;

  /** Current shift note text — required by the AI service for append mode. */
  @IsOptional()
  @IsString()
  existingNotes?: string;
}
