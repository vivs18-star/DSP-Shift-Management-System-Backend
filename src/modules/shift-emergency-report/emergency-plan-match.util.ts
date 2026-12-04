import { EmergencyPlanScope } from '@modules/emergency-plan/entities/emergency-plan.entity';

/** Minimum match percent required to show an approved plan to the DSP. */
export const EMERGENCY_PLAN_MIN_MATCH_PERCENT = 80;

export type EmergencyPlanMatchCandidate = {
  id: string;
  name: string;
  scope: EmergencyPlanScope;
  matchText: string;
};

export type EmergencyPlanRankedMatch = {
  planId: string;
  matchPercent: number;
};

export type EmergencyPlanMatchResult = {
  planId: string | null;
  categoryLabel: string | null;
  /** @deprecated Raw keyword score; use matchPercent for threshold checks. */
  score: number;
  matchPercent: number | null;
  rankedMatches: EmergencyPlanRankedMatch[];
};

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'to',
  'of',
  'in',
  'on',
  'at',
  'is',
  'was',
  'were',
  'client',
  'dsp',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/** Flatten form submission values into searchable text (no PHI in logs). */
export function flattenFormSubmissionData(
  data: Record<string, unknown> | null | undefined,
): string {
  if (!data || typeof data !== 'object') {
    return '';
  }
  const parts: string[] = [];
  const walk = (value: unknown): void => {
    if (value == null) {
      return;
    }
    if (typeof value === 'string' || typeof value === 'number') {
      parts.push(String(value));
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (typeof value === 'object') {
      Object.values(value as Record<string, unknown>).forEach(walk);
    }
  };
  walk(data);
  return parts.join(' ');
}

export function buildEmergencyPlanMatchText(input: {
  name: string;
  templateName?: string | null;
  formData?: Record<string, unknown> | null;
}): string {
  return [
    input.name,
    input.templateName ?? '',
    flattenFormSubmissionData(input.formData),
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TOKEN_ALIASES: Record<string, string[]> = {
  fell: ['fall', 'fallen'],
  fallen: ['fall'],
};

function tokenInText(token: string, text: string): boolean {
  if (text.includes(token)) {
    return true;
  }
  for (const alias of TOKEN_ALIASES[token] ?? []) {
    if (text.includes(alias)) {
      return true;
    }
  }
  if (token.endsWith('ed') && token.length > 4) {
    const stem = token.slice(0, -2);
    return stem.length > 2 && text.includes(stem);
  }
  if (token.endsWith('ing') && token.length > 5) {
    const stem = token.slice(0, -3);
    return stem.length > 2 && text.includes(stem);
  }
  return false;
}

function keywordMatchPercent(
  statement: string,
  candidate: EmergencyPlanMatchCandidate,
): number {
  const statementTokens = tokenize(statement);
  if (!statementTokens.length) {
    return 0;
  }
  const statementLower = statement.toLowerCase();
  const corpus = `${candidate.name} ${candidate.matchText}`.toLowerCase();
  const corpusTokens = tokenize(corpus);

  let statementHits = 0;
  for (const token of statementTokens) {
    if (tokenInText(token, corpus)) {
      statementHits += 1;
    }
  }
  let corpusHits = 0;
  for (const token of corpusTokens) {
    if (tokenInText(token, statementLower)) {
      corpusHits += 1;
    }
  }

  const statementCoverage = statementHits / statementTokens.length;
  const corpusEcho =
    corpusTokens.length > 0
      ? corpusHits / Math.min(corpusTokens.length, 12)
      : 0;

  let percent = Math.round(statementCoverage * 100 + corpusEcho * 10);
  if (candidate.scope === EmergencyPlanScope.CLIENTS) {
    percent = Math.min(100, percent + 3);
  }
  return Math.min(100, Math.max(0, percent));
}

export function selectHighestQualifiedMatch(
  ranked: EmergencyPlanRankedMatch[],
  candidates: EmergencyPlanMatchCandidate[],
  minPercent: number = EMERGENCY_PLAN_MIN_MATCH_PERCENT,
): EmergencyPlanMatchResult {
  if (!ranked.length) {
    return {
      planId: null,
      categoryLabel: null,
      score: 0,
      matchPercent: null,
      rankedMatches: [],
    };
  }
  const ordered = [...ranked].sort((a, b) => b.matchPercent - a.matchPercent);
  const top = ordered[0];
  const candidate = candidates.find((c) => c.id === top.planId);
  if (top.matchPercent < minPercent) {
    return {
      planId: null,
      categoryLabel: null,
      score: top.matchPercent,
      matchPercent: top.matchPercent,
      rankedMatches: ordered,
    };
  }
  return {
    planId: top.planId,
    categoryLabel: candidate?.name ?? null,
    score: top.matchPercent,
    matchPercent: top.matchPercent,
    rankedMatches: ordered,
  };
}

/**
 * Deterministic fallback when the LLM matcher is unavailable.
 * Scores each plan 0–100 and picks the highest at or above the threshold.
 */
export function matchEmergencyPlanByKeywords(
  statement: string,
  candidates: EmergencyPlanMatchCandidate[],
): EmergencyPlanMatchResult {
  if (!candidates.length) {
    return {
      planId: null,
      categoryLabel: null,
      score: 0,
      matchPercent: null,
      rankedMatches: [],
    };
  }

  const ranked: EmergencyPlanRankedMatch[] = candidates.map((candidate) => ({
    planId: candidate.id,
    matchPercent: keywordMatchPercent(statement, candidate),
  }));

  return selectHighestQualifiedMatch(ranked, candidates);
}
