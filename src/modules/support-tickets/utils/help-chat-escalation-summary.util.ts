const SUMMARY_SECTION_RE =
  /(?:^|\n)\s*#{0,3}\s*(SUBJECT|ISSUE SUMMARY|ESCALATION REASON|CONVERSATION SUMMARY|METADATA)\s*:/gi;

/**
 * Help Chat escalations post the structured summary as the first ticket message,
 * which duplicates the ticket description. Requester-facing threads skip it.
 */
export const isHelpChatEscalationSummaryBody = (
  body: string | null | undefined,
  description?: string | null,
): boolean => {
  const text = body?.trim() ?? '';
  if (!text) {
    return false;
  }

  const descriptionText = description?.trim() ?? '';
  if (descriptionText && text === descriptionText) {
    return true;
  }

  const matches = text.match(SUMMARY_SECTION_RE);
  return (matches?.length ?? 0) >= 2;
};
