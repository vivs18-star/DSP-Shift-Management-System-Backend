import {
  AI_AUDIT_CATEGORY_CONFIG,
  AI_AUDIT_HIGH_ERROR_RATE_THRESHOLD,
  AI_AUDIT_LOW_ACCURACY_THRESHOLD,
  AI_AUDIT_LOW_PRECISION_THRESHOLD,
  AI_AUDIT_LOW_RECALL_THRESHOLD,
  AI_AUDIT_LOW_REVIEW_COVERAGE_THRESHOLD,
  AI_AUDIT_MIN_SAMPLE,
  AI_AUDIT_REGRESSION_THRESHOLD,
  AiAuditCategory,
} from './ai-audit.constants';

/**
 * Raw tallies for one category and one period.
 *
 * "Positive" means the AI raised something (a suggestion, an incident, a
 * documentation gap). A true positive is one a human confirmed; a false
 * positive is one a human rejected or dismissed.
 */
export interface AiAuditCounts {
  /** AI decisions made in the period (including unreviewed and failed ones). */
  totalDecisions: number;
  /** AI decisions a human has given a verdict on. */
  reviewed: number;
  /** AI decisions still waiting for a human verdict. */
  pending: number;
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
  /** Positives a human accepted only after editing them (subset of TP). */
  edited: number;
  /** Runs where the AI or bot failed to produce a decision at all. */
  errors: number;
}

export interface AiAuditMetrics {
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
  falsePositiveRate: number | null;
  falseNegativeRate: number | null;
  falseDiscoveryRate: number | null;
  editRate: number | null;
  reviewCoverage: number | null;
  errorRate: number | null;
}

export interface AiAuditTrend {
  previousAccuracy: number | null;
  accuracyDelta: number | null;
}

export type AiAuditFindingSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface AiAuditFinding {
  code: string;
  severity: AiAuditFindingSeverity;
  message: string;
}

export const emptyAuditCounts = (): AiAuditCounts => ({
  totalDecisions: 0,
  reviewed: 0,
  pending: 0,
  truePositives: 0,
  falsePositives: 0,
  trueNegatives: 0,
  falseNegatives: 0,
  edited: 0,
  errors: 0,
});

export function addAuditCounts(
  target: AiAuditCounts,
  source: Partial<AiAuditCounts>,
): AiAuditCounts {
  for (const key of Object.keys(target) as Array<keyof AiAuditCounts>) {
    target[key] += source[key] ?? 0;
  }
  return target;
}

/** Ratio rounded to 4 decimals, or null when the denominator is empty. */
export function safeRatio(numerator: number, denominator: number) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10_000) / 10_000;
}

export function computeAuditMetrics(
  category: AiAuditCategory,
  counts: AiAuditCounts,
): AiAuditMetrics {
  const config = AI_AUDIT_CATEGORY_CONFIG[category];
  const tp = counts.truePositives;
  const fp = counts.falsePositives;
  const tn = counts.trueNegatives;
  const fn = counts.falseNegatives;

  const reviewCoverage = safeRatio(counts.reviewed, counts.totalDecisions);
  const errorRate = safeRatio(counts.errors, counts.totalDecisions);

  if (!config.humanReviewed) {
    return {
      accuracy: null,
      precision: null,
      recall: null,
      f1Score: null,
      falsePositiveRate: null,
      falseNegativeRate: null,
      falseDiscoveryRate: null,
      editRate: null,
      reviewCoverage: null,
      errorRate,
    };
  }

  const precision = safeRatio(tp, tp + fp);
  const recall = config.observesFalseNegatives ? safeRatio(tp, tp + fn) : null;
  const f1Score =
    precision !== null && recall !== null && precision + recall > 0
      ? Math.round(((2 * precision * recall) / (precision + recall)) * 10_000) /
        10_000
      : null;

  return {
    accuracy: safeRatio(tp + tn, tp + tn + fp + fn),
    precision,
    recall,
    f1Score,
    falsePositiveRate: config.observesTrueNegatives
      ? safeRatio(fp, fp + tn)
      : null,
    falseNegativeRate: config.observesFalseNegatives
      ? safeRatio(fn, fn + tp)
      : null,
    falseDiscoveryRate: safeRatio(fp, tp + fp),
    editRate: safeRatio(counts.edited, tp),
    reviewCoverage,
    errorRate,
  };
}

export function computeAuditTrend(
  current: number | null,
  previous: number | null | undefined,
): AiAuditTrend {
  if (previous === null || previous === undefined) {
    return { previousAccuracy: null, accuracyDelta: null };
  }
  return {
    previousAccuracy: previous,
    accuracyDelta:
      current === null
        ? null
        : Math.round((current - previous) * 10_000) / 10_000,
  };
}

const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;

/** Plain-language areas needing improvement for one category. */
export function buildAuditFindings(
  category: AiAuditCategory,
  counts: AiAuditCounts,
  metrics: AiAuditMetrics,
  trend: AiAuditTrend,
): AiAuditFinding[] {
  const label = AI_AUDIT_CATEGORY_CONFIG[category].label;
  const findings: AiAuditFinding[] = [];
  const judged =
    counts.truePositives +
    counts.falsePositives +
    counts.trueNegatives +
    counts.falseNegatives;

  if (counts.totalDecisions === 0 && judged === 0) {
    return [
      {
        code: 'NO_ACTIVITY',
        severity: 'INFO',
        message: `${label}: no AI activity in this period.`,
      },
    ];
  }

  if (
    metrics.errorRate !== null &&
    counts.totalDecisions >= AI_AUDIT_MIN_SAMPLE &&
    metrics.errorRate > AI_AUDIT_HIGH_ERROR_RATE_THRESHOLD
  ) {
    findings.push({
      code: 'HIGH_ERROR_RATE',
      severity: 'CRITICAL',
      message: `${label}: ${pct(metrics.errorRate)} of runs failed (${counts.errors} of ${counts.totalDecisions}).`,
    });
  }

  if (judged < AI_AUDIT_MIN_SAMPLE) {
    if (AI_AUDIT_CATEGORY_CONFIG[category].humanReviewed) {
      findings.push({
        code: 'INSUFFICIENT_SAMPLE',
        severity: 'INFO',
        message: `${label}: only ${judged} human-reviewed decision(s); too few to judge accuracy.`,
      });
    }
    return findings;
  }

  if (
    metrics.accuracy !== null &&
    metrics.accuracy < AI_AUDIT_LOW_ACCURACY_THRESHOLD
  ) {
    findings.push({
      code: 'LOW_ACCURACY',
      severity: 'WARNING',
      message: `${label}: accuracy is ${pct(metrics.accuracy)}, below the ${pct(AI_AUDIT_LOW_ACCURACY_THRESHOLD)} target.`,
    });
  }

  if (
    metrics.precision !== null &&
    metrics.precision < AI_AUDIT_LOW_PRECISION_THRESHOLD
  ) {
    findings.push({
      code: 'HIGH_FALSE_POSITIVES',
      severity: 'WARNING',
      message: `${label}: ${counts.falsePositives} false positive(s); reviewers rejected ${pct(1 - metrics.precision)} of what the AI raised.`,
    });
  }

  if (
    metrics.recall !== null &&
    metrics.recall < AI_AUDIT_LOW_RECALL_THRESHOLD
  ) {
    findings.push({
      code: 'HIGH_FALSE_NEGATIVES',
      severity: 'WARNING',
      message: `${label}: ${counts.falseNegatives} false negative(s); the AI missed ${pct(1 - metrics.recall)} of the cases humans found.`,
    });
  }

  if (
    metrics.reviewCoverage !== null &&
    metrics.reviewCoverage < AI_AUDIT_LOW_REVIEW_COVERAGE_THRESHOLD
  ) {
    findings.push({
      code: 'LOW_REVIEW_COVERAGE',
      severity: 'INFO',
      message: `${label}: only ${pct(metrics.reviewCoverage)} of AI decisions were reviewed by a human (${counts.pending} pending).`,
    });
  }

  if (
    trend.accuracyDelta !== null &&
    trend.accuracyDelta <= -AI_AUDIT_REGRESSION_THRESHOLD
  ) {
    findings.push({
      code: 'ACCURACY_REGRESSION',
      severity: 'WARNING',
      message: `${label}: accuracy fell by ${pct(-trend.accuracyDelta)} since the previous audit.`,
    });
  }

  return findings;
}
