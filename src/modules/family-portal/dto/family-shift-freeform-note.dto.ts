import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export const FAMILY_SHIFT_FREEFORM_NOTE_SCOPES = [
  'SHIFT',
  'CHECKLIST',
] as const;
export type FamilyShiftFreeformNoteScopeDto =
  (typeof FAMILY_SHIFT_FREEFORM_NOTE_SCOPES)[number];

export class UpsertFamilyShiftFreeformNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content: string;

  @IsOptional()
  @IsIn(FAMILY_SHIFT_FREEFORM_NOTE_SCOPES)
  noteScope?: FamilyShiftFreeformNoteScopeDto;

  /** @deprecated Use noteScope CHECKLIST instead */
  @IsOptional()
  @IsUUID()
  shiftCarePlanItemId?: string;
}
