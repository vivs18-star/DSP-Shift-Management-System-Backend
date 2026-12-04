export class PreviousSessionReviewDspDto {
  id: string;
  firstName: string;
  lastName: string;
}

export class PreviousSessionReviewCompletedItemDto {
  sourceLabelKey: string;
  label: string;
  status: 'COMPLETED';
  comment: string | null;
}

export class PreviousSessionReviewVisitPrefillDto {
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

export class PreviousSessionReviewDto {
  sourceVisitId: string;
  sourceDsp: PreviousSessionReviewDspDto;
  endedAt: string | null;
  submittedAt: string | null;
  canAutofill: boolean;
  completedItems: PreviousSessionReviewCompletedItemDto[];
  summaryNotes: string | null;
  visitPrefill: PreviousSessionReviewVisitPrefillDto | null;
}
