/**
 * Pure keyword-matching helpers for Phase 7 (Admin Incident Keywords).
 *
 * Matching strategy: case-insensitive substring match (not regex). Chosen
 * per the task brief's preference — org admins configure plain phrases
 * (e.g. "fell", "bruise", "police") and expect any casing/occurrence to
 * match; regex adds authoring complexity and injection/perf risk for no
 * clear benefit at this stage. Revisit if word-boundary or fuzzy matching
 * is later required.
 */

export interface KeywordScanSource {
  /** Human-readable label shown in the alert excerpt, e.g. "Shift Notes". */
  source: string;
  text: string | null | undefined;
}

export interface KeywordMatch {
  keyword: string;
  source: string;
  excerpt: string;
}

const EXCERPT_RADIUS = 40;

function buildExcerpt(
  text: string,
  matchIndex: number,
  matchLength: number,
): string {
  const start = Math.max(0, matchIndex - EXCERPT_RADIUS);
  const end = Math.min(text.length, matchIndex + matchLength + EXCERPT_RADIUS);
  const slice = text.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

/**
 * Scans each source's text for any configured keyword (case-insensitive
 * substring). Returns one match per (source, keyword) pair found, each
 * carrying a short excerpt of surrounding text for the alert details.
 */
export function findKeywordMatches(
  keywords: string[],
  sources: KeywordScanSource[],
): KeywordMatch[] {
  const cleanKeywords = Array.from(
    new Set(
      keywords.map((k) => k.trim()).filter((k): k is string => k.length > 0),
    ),
  );
  if (cleanKeywords.length === 0) return [];

  const matches: KeywordMatch[] = [];

  for (const { source, text } of sources) {
    if (!text) continue;
    const lowerText = text.toLowerCase();

    for (const keyword of cleanKeywords) {
      const lowerKeyword = keyword.toLowerCase();
      const index = lowerText.indexOf(lowerKeyword);
      if (index === -1) continue;

      matches.push({
        keyword,
        source,
        excerpt: buildExcerpt(text, index, lowerKeyword.length),
      });
    }
  }

  return matches;
}
