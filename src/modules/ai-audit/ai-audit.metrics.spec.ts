import { AiAuditCategory } from './ai-audit.constants';
import {
  type AiAuditCounts,
  buildAuditFindings,
  computeAuditMetrics,
  computeAuditTrend,
  emptyAuditCounts,
  safeRatio,
} from './ai-audit.metrics';
import {
  suggestionCountsFromStatuses,
  validationCountsFromOutcomes,
  workflowCountsFromStatuses,
} from './ai-audit.collector';

const counts = (overrides: Partial<AiAuditCounts>): AiAuditCounts => ({
  ...emptyAuditCounts(),
  ...overrides,
});

describe('safeRatio', () => {
  it('returns null for an empty denominator', () => {
    expect(safeRatio(3, 0)).toBeNull();
  });

  it('rounds to four decimals', () => {
    expect(safeRatio(1, 3)).toBe(0.3333);
  });
});

describe('computeAuditMetrics', () => {
  it('computes the confusion-matrix rates for the validation rule', () => {
    const metrics = computeAuditMetrics(
      AiAuditCategory.CARE_PLAN_VALIDATION,
      counts({
        totalDecisions: 100,
        reviewed: 90,
        pending: 10,
        truePositives: 20,
        falsePositives: 5,
        trueNegatives: 60,
        falseNegatives: 5,
      }),
    );

    expect(metrics.accuracy).toBe(0.8889); // 80 / 90
    expect(metrics.precision).toBe(0.8); // 20 / 25
    expect(metrics.recall).toBe(0.8); // 20 / 25
    expect(metrics.f1Score).toBe(0.8);
    expect(metrics.falsePositiveRate).toBe(0.0769); // 5 / 65
    expect(metrics.falseNegativeRate).toBe(0.2); // 5 / 25
    expect(metrics.reviewCoverage).toBe(0.9);
  });

  it('does not invent recall or FP rate for suggestions humans cannot miss', () => {
    const metrics = computeAuditMetrics(
      AiAuditCategory.SHIFT_SUMMARY,
      counts({
        totalDecisions: 10,
        reviewed: 10,
        truePositives: 8,
        falsePositives: 2,
        edited: 4,
      }),
    );

    expect(metrics.accuracy).toBe(0.8);
    expect(metrics.precision).toBe(0.8);
    expect(metrics.recall).toBeNull();
    expect(metrics.falsePositiveRate).toBeNull();
    expect(metrics.falseNegativeRate).toBeNull();
    expect(metrics.falseDiscoveryRate).toBe(0.2);
    expect(metrics.editRate).toBe(0.5);
  });

  it('reports recall for incident detection using missed incidents', () => {
    const metrics = computeAuditMetrics(
      AiAuditCategory.INCIDENT_DETECTION,
      counts({ truePositives: 6, falsePositives: 2, falseNegatives: 2 }),
    );
    expect(metrics.recall).toBe(0.75);
    expect(metrics.falseNegativeRate).toBe(0.25);
    expect(metrics.accuracy).toBe(0.6);
  });

  it('only reports reliability for workflow bots', () => {
    const metrics = computeAuditMetrics(
      AiAuditCategory.WORKFLOW_AUTOMATION,
      counts({ totalDecisions: 50, errors: 5 }),
    );
    expect(metrics.accuracy).toBeNull();
    expect(metrics.precision).toBeNull();
    expect(metrics.errorRate).toBe(0.1);
  });

  it('returns nulls when nothing was reviewed', () => {
    const metrics = computeAuditMetrics(
      AiAuditCategory.CARE_PLAN_ALIGN,
      counts({ totalDecisions: 4, pending: 4 }),
    );
    expect(metrics.accuracy).toBeNull();
    expect(metrics.reviewCoverage).toBe(0);
  });
});

describe('computeAuditTrend', () => {
  it('has no trend without a previous run', () => {
    expect(computeAuditTrend(0.9, null)).toEqual({
      previousAccuracy: null,
      accuracyDelta: null,
    });
  });

  it('computes the change versus the previous run', () => {
    expect(computeAuditTrend(0.8, 0.9)).toEqual({
      previousAccuracy: 0.9,
      accuracyDelta: -0.1,
    });
  });
});

describe('buildAuditFindings', () => {
  const codes = (
    category: AiAuditCategory,
    c: AiAuditCounts,
    prev?: number,
  ) => {
    const metrics = computeAuditMetrics(category, c);
    return buildAuditFindings(
      category,
      c,
      metrics,
      computeAuditTrend(metrics.accuracy, prev),
    ).map((f) => f.code);
  };

  it('notes a period without AI activity', () => {
    expect(codes(AiAuditCategory.SHIFT_SUMMARY, emptyAuditCounts())).toEqual([
      'NO_ACTIVITY',
    ]);
  });

  it('does not judge accuracy on a tiny sample', () => {
    expect(
      codes(
        AiAuditCategory.SHIFT_SUMMARY,
        counts({ totalDecisions: 2, reviewed: 2, falsePositives: 2 }),
      ),
    ).toEqual(['INSUFFICIENT_SAMPLE']);
  });

  it('flags false positives, false negatives and regressions', () => {
    const result = codes(
      AiAuditCategory.CARE_PLAN_VALIDATION,
      counts({
        totalDecisions: 40,
        reviewed: 40,
        truePositives: 10,
        falsePositives: 10,
        trueNegatives: 10,
        falseNegatives: 10,
      }),
      0.9,
    );
    expect(result).toEqual(
      expect.arrayContaining([
        'LOW_ACCURACY',
        'HIGH_FALSE_POSITIVES',
        'HIGH_FALSE_NEGATIVES',
        'ACCURACY_REGRESSION',
      ]),
    );
  });

  it('flags low review coverage', () => {
    expect(
      codes(
        AiAuditCategory.SHIFT_SUMMARY,
        counts({
          totalDecisions: 30,
          reviewed: 10,
          pending: 20,
          truePositives: 10,
        }),
      ),
    ).toEqual(['LOW_REVIEW_COVERAGE']);
  });

  it('flags failing workflow bots', () => {
    expect(
      codes(
        AiAuditCategory.WORKFLOW_AUTOMATION,
        counts({ totalDecisions: 20, errors: 5 }),
      ),
    ).toEqual(['HIGH_ERROR_RATE']);
  });
});

describe('suggestionCountsFromStatuses', () => {
  it('maps human review statuses to outcomes', () => {
    expect(
      suggestionCountsFromStatuses([
        { status: 'ACCEPTED', count: 5 },
        { status: 'EDITED_ACCEPTED', count: 2 },
        { status: 'REVIEWED', count: 1 },
        { status: 'REJECTED', count: 3 },
        { status: 'DISMISSED', count: 1 },
        { status: 'AWAITING_REVIEW', count: 4 },
        { status: 'UNRESOLVED', count: 1 },
      ]),
    ).toEqual({
      totalDecisions: 17,
      reviewed: 12,
      pending: 5,
      truePositives: 8,
      falsePositives: 4,
      trueNegatives: 0,
      falseNegatives: 0,
      edited: 2,
      errors: 0,
    });
  });
});

describe('validationCountsFromOutcomes', () => {
  it('compares the rule with the billing decision', () => {
    expect(
      validationCountsFromOutcomes([
        { aiOutcome: 'FLAGGED', humanOutcome: 'REJECTED', count: 3 },
        { aiOutcome: 'FLAGGED', humanOutcome: 'APPROVED', count: 2 },
        { aiOutcome: 'PASSED', humanOutcome: 'APPROVED', count: 10 },
        { aiOutcome: 'PASSED', humanOutcome: 'REJECTED', count: 1 },
        { aiOutcome: 'PASSED', humanOutcome: 'COMPLETED', count: 4 },
        { aiOutcome: 'ERROR', humanOutcome: 'APPROVED', count: 2 },
      ]),
    ).toEqual({
      totalDecisions: 22,
      reviewed: 16,
      pending: 4,
      truePositives: 3,
      falsePositives: 2,
      trueNegatives: 10,
      falseNegatives: 1,
      edited: 0,
      errors: 2,
    });
  });
});

describe('workflowCountsFromStatuses', () => {
  it('counts failed runs as errors', () => {
    expect(
      workflowCountsFromStatuses([
        { status: 'SUCCESS', count: 8 },
        { status: 'FAILED', count: 2 },
        { status: 'SCHEDULED', count: 1 },
      ]),
    ).toEqual(
      expect.objectContaining({ totalDecisions: 11, errors: 2, pending: 1 }),
    );
  });
});
