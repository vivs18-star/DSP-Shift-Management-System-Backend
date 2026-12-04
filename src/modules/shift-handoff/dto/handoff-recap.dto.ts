import { ShiftEvidenceType } from '@modules/shift-evidence/entities/shift-evidence.entity';

export class HandoffSourceDspDto {
  id: string;
  firstName: string;
  lastName: string;
}

export class HandoffShiftWindowDto {
  startedAt: string;
  endedAt: string | null;
}

export class HandoffCarePlanItemDto {
  id: string;
  label: string;
  status: string;
  comment?: string | null;
}

export class HandoffCarePlanSummaryDto {
  total: number;
  completed: number;
  skipped: number;
  pending: number;
  items: HandoffCarePlanItemDto[];
}

export class HandoffNoteDto {
  id: string;
  type: ShiftEvidenceType;
  content: string | null;
  transcriptText: string | null;
  createdAt: string;
}

export class HandoffBreakLogEntryDto {
  event: string;
  timestamp: string;
}

export class HandoffRecapDto {
  targetVisitId: string;
  sourceVisitId: string;
  clientId: string;
  clientName: string;
  sourceDsp: HandoffSourceDspDto;
  shiftWindow: HandoffShiftWindowDto;
  carePlanSummary: HandoffCarePlanSummaryDto;
  notes: HandoffNoteDto[];
  breakLog: HandoffBreakLogEntryDto[];
  acknowledgedAt: string | null;
  generatedAt: string;
}

export class HandoffAcknowledgeResponseDto {
  acknowledgedAt: string;
}
