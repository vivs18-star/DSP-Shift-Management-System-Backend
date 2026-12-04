import { ShiftCarePlanItemAuditAction } from './entities/shift-care-plan-item-audit.entity';
import { ShiftCarePlanItem } from './entities/shift-care-plan-item.entity';

type AiFlagsRecord = Record<string, unknown> | null | undefined;

function readAiStatus(flags: AiFlagsRecord): string | null {
  const status = flags?.aiSuggestionStatus;
  return typeof status === 'string' ? status : null;
}

function readSuggestedText(flags: AiFlagsRecord): string | null {
  const text = flags?.suggestedText;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

export function resolveAuditActionFromItemUpdate(params: {
  previousItem: ShiftCarePlanItem;
  nextComment: string | null;
  nextAiFlags: AiFlagsRecord;
}): {
  action: ShiftCarePlanItemAuditAction;
  aiSuggestedText: string | null;
  finalSavedText: string | null;
} | null {
  const previousStatus = readAiStatus(params.previousItem.aiFlags);
  const nextStatus = readAiStatus(params.nextAiFlags);
  const suggestedText =
    readSuggestedText(params.nextAiFlags) ??
    readSuggestedText(params.previousItem.aiFlags);
  const previousComment = (params.previousItem.comment ?? '').trim();
  const nextComment = (params.nextComment ?? '').trim();

  if (nextStatus === 'accepted' && previousStatus !== 'accepted') {
    return {
      action: ShiftCarePlanItemAuditAction.ACCEPTED,
      aiSuggestedText: suggestedText,
      finalSavedText: nextComment || null,
    };
  }
  if (nextStatus === 'rejected' && previousStatus !== 'rejected') {
    return {
      action: ShiftCarePlanItemAuditAction.REJECTED,
      aiSuggestedText: suggestedText,
      finalSavedText: nextComment || null,
    };
  }
  if (nextStatus === 'edited' && previousStatus === 'accepted') {
    return {
      action: ShiftCarePlanItemAuditAction.EDITED,
      aiSuggestedText: suggestedText,
      finalSavedText: nextComment || null,
    };
  }
  if (nextStatus === 'unresolved' && previousStatus !== 'unresolved') {
    return {
      action: ShiftCarePlanItemAuditAction.UNRESOLVED,
      aiSuggestedText: null,
      finalSavedText: nextComment || null,
    };
  }
  if (nextComment && nextComment !== previousComment) {
    return {
      action: ShiftCarePlanItemAuditAction.COMMENT_SAVED,
      aiSuggestedText: suggestedText,
      finalSavedText: nextComment,
    };
  }

  return null;
}

export function mapAuditActionLabel(
  action: ShiftCarePlanItemAuditAction,
): string {
  switch (action) {
    case ShiftCarePlanItemAuditAction.SUGGESTION_GENERATED:
      return 'Suggestion generated';
    case ShiftCarePlanItemAuditAction.ACCEPTED:
      return 'Accepted';
    case ShiftCarePlanItemAuditAction.REJECTED:
      return 'Rejected';
    case ShiftCarePlanItemAuditAction.EDITED:
      return 'Edited';
    case ShiftCarePlanItemAuditAction.UNRESOLVED:
      return 'Unresolved';
    case ShiftCarePlanItemAuditAction.COMMENT_SAVED:
      return 'Comment saved';
    default:
      return action;
  }
}
