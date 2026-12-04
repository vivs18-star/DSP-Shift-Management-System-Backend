import { DocumentationStatus } from '@modules/visit/entities/visit.entity';
import {
  AiSuggestion,
  AiSuggestionConfidence,
  AiSuggestionStatus,
  AiSuggestionType,
} from '../entities/ai-suggestion.entity';
import { AiSuggestionEvent } from '../entities/ai-suggestion-event.entity';
import {
  ShiftEvidence,
  ShiftEvidenceType,
} from '@modules/shift-evidence/entities/shift-evidence.entity';

const STATUS_DISPLAY: Record<AiSuggestionStatus, string> = {
  [AiSuggestionStatus.AWAITING_REVIEW]: 'Awaiting Review',
  [AiSuggestionStatus.UNRESOLVED]: 'Unresolved',
  [AiSuggestionStatus.IN_REVIEW]: 'In Review',
  [AiSuggestionStatus.REJECTED]: 'Rejected',
  [AiSuggestionStatus.ACCEPTED]: 'Accepted',
  [AiSuggestionStatus.EDITED_ACCEPTED]: 'Edited',
  [AiSuggestionStatus.REVIEWED]: 'Reviewed',
  [AiSuggestionStatus.DISMISSED]: 'Dismissed',
};

const CONFIDENCE_DISPLAY: Record<AiSuggestionConfidence, string> = {
  [AiSuggestionConfidence.HIGH]: 'High',
  [AiSuggestionConfidence.MEDIUM]: 'Medium',
  [AiSuggestionConfidence.LOW]: 'Low',
};

export function mapConfidenceFromApi(
  value?: string | null,
): AiSuggestionConfidence | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase();
  if (normalized === 'HIGH') return AiSuggestionConfidence.HIGH;
  if (normalized === 'MEDIUM') return AiSuggestionConfidence.MEDIUM;
  if (normalized === 'LOW') return AiSuggestionConfidence.LOW;
  return null;
}

function incidentFieldsFromSuggestion(suggestion: AiSuggestion) {
  const fields = suggestion.fields ?? {};
  const incidentSeverity =
    typeof fields.incidentSeverity === 'string'
      ? fields.incidentSeverity
      : undefined;
  const incidentTypes = Array.isArray(fields.incidentTypes)
    ? (fields.incidentTypes as string[])
    : undefined;
  const suggestedNextStep =
    typeof fields.suggestedNextStep === 'string'
      ? fields.suggestedNextStep
      : undefined;
  return { incidentSeverity, incidentTypes, suggestedNextStep };
}

export function toQueueItemDto(
  suggestion: AiSuggestion,
  clientName: string,
  dspName: string,
  clientId: string,
  dspId: string | null,
) {
  const { incidentSeverity, incidentTypes } =
    incidentFieldsFromSuggestion(suggestion);

  return {
    id: suggestion.id,
    shiftId: suggestion.visitId,
    visitId: suggestion.visitId,
    client: clientName,
    clientId,
    dsp: dspName,
    dspId: dspId ?? '',
    itemType: suggestion.itemTypeLabel ?? 'Shift Summary',
    suggestionType: suggestion.suggestionType,
    suggestionStatus: STATUS_DISPLAY[suggestion.status] ?? suggestion.status,
    generatedAt: suggestion.createdAt.toISOString(),
    confidence: suggestion.confidence
      ? CONFIDENCE_DISPLAY[suggestion.confidence]
      : 'Medium',
    aiSuggestion: suggestion.suggestionText,
    incidentSeverity,
    incidentTypes:
      suggestion.suggestionType === AiSuggestionType.INCIDENT_DETECTION
        ? incidentTypes
        : undefined,
  };
}

const EVENT_STATUS_MAP: Record<string, string> = {
  GENERATED: 'pending',
  ACCEPTED: 'accepted',
  EDITED: 'edited',
  REJECTED: 'rejected',
  ESCALATED: 'escalated',
  ASSIGNED: 'assigned',
  UNRESOLVED: 'pending',
};

const EVENT_OUTCOME_MAP: Record<string, string> = {
  GENERATED: 'Generated',
  ACCEPTED: 'Accepted',
  EDITED: 'Edited & Accepted',
  REJECTED: 'Rejected',
  ESCALATED: 'Escalated',
  ASSIGNED: 'Assigned',
  UNRESOLVED: 'Unresolved',
};

export function toActivityItemDto(event: AiSuggestionEvent) {
  const actor = event.actorUser;
  const actorName = actor
    ? `${actor.firstName ?? ''} ${actor.lastName ?? ''}`.trim() || actor.email
    : null;

  const suggestion = event.suggestion;

  return {
    id: event.id,
    type: event.eventType.toLowerCase(),
    message: event.message,
    timestamp: event.createdAt.toISOString(),
    status: EVENT_STATUS_MAP[event.eventType] ?? 'pending',
    outcome: EVENT_OUTCOME_MAP[event.eventType] ?? event.eventType,
    actorName,
    shiftId: event.visitId,
    itemType: suggestion?.itemTypeLabel ?? null,
  };
}

export function mapEvidenceType(type: ShiftEvidenceType): string {
  switch (type) {
    case ShiftEvidenceType.NOTEPAD:
      return 'notepad';
    case ShiftEvidenceType.VOICE:
      return 'voice';
    case ShiftEvidenceType.IMAGE:
      return 'image';
    case ShiftEvidenceType.NOTE:
      return 'shift-note';
    default:
      return String(type).toLowerCase();
  }
}

export function toEvidenceSourceDto(
  evidence: ShiftEvidence,
  createdByName: string,
) {
  return {
    id: evidence.id,
    type: mapEvidenceType(evidence.type),
    label:
      evidence.type === ShiftEvidenceType.VOICE
        ? 'Voice Transcript'
        : evidence.type === ShiftEvidenceType.IMAGE
          ? 'Uploaded Image'
          : evidence.type === ShiftEvidenceType.NOTEPAD
            ? 'Notepad Entry'
            : 'Shift Note',
    timestamp: evidence.createdAt.toISOString(),
    createdBy: createdByName,
    content: evidence.transcriptText ?? evidence.content ?? '',
    sourceId: evidence.id,
    metadata: evidence.fileId ? `file:${evidence.fileId}` : undefined,
  };
}

export function toSuggestionDetailDto(params: {
  suggestion: AiSuggestion;
  clientName: string;
  dspName: string;
  clientId: string;
  dspId: string | null;
  shiftDate: string | null;
  carePlanVersion: string | null;
  shiftDocumentationStatus: string;
  evidenceSources: ReturnType<typeof toEvidenceSourceDto>[];
  reviewedByName: string | null;
  visitNotes: string | null;
}) {
  const { suggestion } = params;
  const item = suggestion.shiftCarePlanItem;
  const { incidentSeverity, incidentTypes, suggestedNextStep } =
    incidentFieldsFromSuggestion(suggestion);

  return {
    ...toQueueItemDto(
      suggestion,
      params.clientName,
      params.dspName,
      params.clientId,
      params.dspId,
    ),
    visitNotes: params.visitNotes,
    incidentSeverity,
    incidentTypes,
    suggestedNextStep,
    shiftDate: params.shiftDate,
    carePlanVersion: params.carePlanVersion,
    targetCarePlanItem: item
      ? {
          itemKind: 'Goal',
          required: item.commentRequired,
          title: item.label,
          description: item.label,
          timingContext: item.frequencyKind,
        }
      : null,
    shiftDocumentationStatus: params.shiftDocumentationStatus,
    shiftCarePlanItemId: suggestion.shiftCarePlanItemId,
    audit: {
      suggestedBy: 'AI Assist',
      generatedAt: suggestion.createdAt.toISOString(),
      reviewedBy: params.reviewedByName,
      reviewedAt: suggestion.reviewedAt?.toISOString() ?? null,
      acceptedAsIs: suggestion.status === AiSuggestionStatus.ACCEPTED,
      editedThenAccepted:
        suggestion.status === AiSuggestionStatus.EDITED_ACCEPTED,
      rejected: suggestion.status === AiSuggestionStatus.REJECTED,
      finalizedByDsp: null,
      evidenceLinkedCount: params.evidenceSources.length,
      suggestionId: suggestion.id,
    },
    evidenceSources: params.evidenceSources,
  };
}

export function documentationStatusLabel(status?: DocumentationStatus | null) {
  if (status === DocumentationStatus.COMPLETE) return 'Complete';
  if (status === DocumentationStatus.INCOMPLETE) return 'Incomplete';
  return 'Unknown';
}
