import { ShiftCarePlanItemAuditAction } from './entities/shift-care-plan-item-audit.entity';
import { ShiftCarePlanItem } from './entities/shift-care-plan-item.entity';
import { resolveAuditActionFromItemUpdate } from './shift-care-plan-audit.util';

describe('resolveAuditActionFromItemUpdate', () => {
  const baseItem = {
    comment: null,
    aiFlags: null,
  } as ShiftCarePlanItem;

  it('detects accepted AI suggestion', () => {
    const result = resolveAuditActionFromItemUpdate({
      previousItem: { ...baseItem, aiFlags: { aiSuggestionStatus: 'idle' } },
      nextComment: 'Final accepted note',
      nextAiFlags: {
        aiSuggestionStatus: 'accepted',
        suggestedText: 'AI text',
      },
    });

    expect(result).toEqual({
      action: ShiftCarePlanItemAuditAction.ACCEPTED,
      aiSuggestedText: 'AI text',
      finalSavedText: 'Final accepted note',
    });
  });

  it('detects manual comment save', () => {
    const result = resolveAuditActionFromItemUpdate({
      previousItem: { ...baseItem, comment: 'Old note' },
      nextComment: 'Updated note',
      nextAiFlags: null,
    });

    expect(result).toEqual({
      action: ShiftCarePlanItemAuditAction.COMMENT_SAVED,
      aiSuggestedText: null,
      finalSavedText: 'Updated note',
    });
  });
});
