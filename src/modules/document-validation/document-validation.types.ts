/** Outcome of checking one file against the category it was uploaded as. */
export enum DocumentValidationVerdict {
  MATCH = 'MATCH',
  MISMATCH = 'MISMATCH',
  /** No conclusive evidence either way (e.g. `scan_001.pdf`). */
  UNCERTAIN = 'UNCERTAIN',
}

export enum DocumentValidationRunKind {
  /** Weekly heuristic bot pass over recent uploads. */
  BOT = 'BOT',
  /** Monthly AI audit of the bot's verdicts. */
  AI_AUDIT = 'AI_AUDIT',
}

export enum DocumentValidationRunStatus {
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  /** AI audit could not run because no AI provider is configured. */
  SKIPPED = 'SKIPPED',
}

export enum DocumentValidationReviewStatus {
  /** Bot (and AI, when it looked) found nothing for a human to do. */
  NOT_REQUIRED = 'NOT_REQUIRED',
  PENDING_REVIEW = 'PENDING_REVIEW',
  /** A human agreed the file is in the wrong category. */
  CONFIRMED_MISMATCH = 'CONFIRMED_MISMATCH',
  /** A human decided the file is in the right category. */
  DISMISSED = 'DISMISSED',
}

export enum DocumentValidationFlaggedBy {
  BOT = 'BOT',
  AI = 'AI',
}

/** Decisions a human reviewer can record on a pending finding. */
export enum DocumentValidationReviewDecision {
  CONFIRMED_MISMATCH = 'CONFIRMED_MISMATCH',
  DISMISSED = 'DISMISSED',
}

/** Categories that make no claim about content, so there is nothing to check. */
export const GENERIC_DOCUMENT_CATEGORIES = new Set([
  '',
  'other',
  'others',
  'misc',
  'miscellaneous',
  'general',
  'unspecified',
  'uncategorized',
  'none',
]);

export function isGenericDocumentCategory(
  category: string | null | undefined,
): boolean {
  return GENERIC_DOCUMENT_CATEGORIES.has((category ?? '').trim().toLowerCase());
}

export const DOCUMENT_VALIDATION_DEFAULTS = {
  BOT_LOOKBACK_DAYS: 7,
  /** Upper bound on files a single bot pass inspects. */
  BOT_MAX_FILES_PER_RUN: 5000,
  AI_SAMPLE_SIZE: 50,
  /** The monthly AI audit looks at bot findings from this many days back. */
  AI_LOOKBACK_DAYS: 35,
  AI_TIMEOUT_MS: 30_000,
  AI_MODEL: 'gpt-4o-mini',
} as const;
