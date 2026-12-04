import { IsOptional, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';

export class AutofillCandidateQueryDto {
  @IsUUID()
  visitId: string;

  /** When true, general notes in visitPrefill are rephrased via the AI service on the backend. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  rephraseNotes?: boolean;
}

export class ShiftAutofillVisitPrefillDto {
  serviceType: string | null;
  notes: string | null;
  clientPresent: boolean;
  clientPresentNote: string | null;
  medicationReviewed: boolean;
  medicationReviewedNote: string | null;
  followUp: boolean;
  followUpNote: string | null;
  safetyCheck: boolean;
  safetyCheckNote: string | null;
}

export class ShiftAutofillItemPrefillDto {
  itemId: string;
  sourceLabelKey: string;
  status: string;
  comment: string | null;
}

export type ShiftAutofillIneligibleReason =
  | 'NO_CURRENT_SNAPSHOT'
  | 'NO_PRIOR_VISIT'
  | 'NO_PRIOR_SNAPSHOT'
  | 'CARE_PLAN_CHANGED'
  | 'ITEM_DEFINITIONS_DIFFER';

export class ShiftAutofillCandidateResponseDto {
  eligible: boolean;
  /** Names the gate that rejected the shift. Present only when eligible is false. */
  reason?: ShiftAutofillIneligibleReason;
  sourceVisitId?: string;
  visitPrefill?: ShiftAutofillVisitPrefillDto;
  itemPrefill?: ShiftAutofillItemPrefillDto[];
  /** True when visitPrefill.notes were rephrased for the new shift. */
  notesRephrased?: boolean;
  /** True when rephrase was requested but the AI service did not return usable text. */
  notesRephraseFailed?: boolean;
}
