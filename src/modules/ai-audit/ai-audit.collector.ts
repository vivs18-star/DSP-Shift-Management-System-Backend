import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import {
  AiSuggestionStatus,
  AiSuggestionType,
} from '@modules/ai-assist/entities/ai-suggestion.entity';
import { AiValidationStatus } from '@modules/visit/entities/visit.entity';
import { WorkflowLogStatus } from '@modules/workflow/types';
import { AiAuditCategory } from './ai-audit.constants';
import {
  type AiAuditCounts,
  addAuditCounts,
  emptyAuditCounts,
} from './ai-audit.metrics';
import type { AiAuditPeriod } from './ai-audit.period';

type CountRow = { key: string | null; count: string | number };

const toNumber = (value: string | number | null | undefined) =>
  Number(value ?? 0) || 0;

/**
 * Turns `ai_suggestions` status counts into audit tallies. Accepting or
 * reviewing confirms the AI (true positive); rejecting or dismissing refutes
 * it (false positive). Anything still in the queue is pending.
 */
export function suggestionCountsFromStatuses(
  rows: Array<{ status: string | null; count: number }>,
): AiAuditCounts {
  const counts = emptyAuditCounts();
  for (const row of rows) {
    const n = row.count;
    counts.totalDecisions += n;
    switch (row.status as AiSuggestionStatus | null) {
      case AiSuggestionStatus.ACCEPTED:
      case AiSuggestionStatus.REVIEWED:
        counts.truePositives += n;
        break;
      case AiSuggestionStatus.EDITED_ACCEPTED:
        counts.truePositives += n;
        counts.edited += n;
        break;
      case AiSuggestionStatus.REJECTED:
      case AiSuggestionStatus.DISMISSED:
        counts.falsePositives += n;
        break;
      default:
        // AWAITING_REVIEW / UNRESOLVED / IN_REVIEW, and any status added
        // later: no human verdict yet.
        counts.pending += n;
    }
  }
  counts.reviewed = counts.truePositives + counts.falsePositives;
  return counts;
}

export type ValidationOutcomeRow = {
  /** FLAGGED (rule found gaps), PASSED, or ERROR (rule could not run). */
  aiOutcome: 'FLAGGED' | 'PASSED' | 'ERROR' | 'OTHER';
  /** APPROVED / REJECTED billing decision, or anything else = pending. */
  humanOutcome: string | null;
  count: number;
};

/**
 * The care plan validation rule against the billing reviewer's decision:
 * a shift the rule flagged and the reviewer rejected is a true positive, a
 * flagged shift the reviewer approved is a false positive, a passed shift
 * that was approved is a true negative, and a passed shift that was
 * rejected is a false negative.
 */
export function validationCountsFromOutcomes(
  rows: ValidationOutcomeRow[],
): AiAuditCounts {
  const counts = emptyAuditCounts();
  for (const row of rows) {
    const n = row.count;
    counts.totalDecisions += n;
    if (row.aiOutcome === 'ERROR') {
      counts.errors += n;
      continue;
    }
    if (row.aiOutcome === 'OTHER') {
      counts.pending += n;
      continue;
    }
    const approved = row.humanOutcome === SHIFT_STATUS.APPROVED;
    const rejected = row.humanOutcome === SHIFT_STATUS.REJECTED;
    if (!approved && !rejected) {
      counts.pending += n;
      continue;
    }
    if (row.aiOutcome === 'FLAGGED') {
      if (rejected) counts.truePositives += n;
      else counts.falsePositives += n;
    } else {
      if (approved) counts.trueNegatives += n;
      else counts.falseNegatives += n;
    }
  }
  counts.reviewed =
    counts.truePositives +
    counts.falsePositives +
    counts.trueNegatives +
    counts.falseNegatives;
  return counts;
}

export function workflowCountsFromStatuses(
  rows: Array<{ status: string | null; count: number }>,
): AiAuditCounts {
  const counts = emptyAuditCounts();
  for (const row of rows) {
    const n = row.count;
    counts.totalDecisions += n;
    const status = row.status as WorkflowLogStatus | null;
    if (status === WorkflowLogStatus.FAILED) {
      counts.errors += n;
    } else if (
      status === WorkflowLogStatus.SCHEDULED ||
      status === WorkflowLogStatus.WAITING
    ) {
      counts.pending += n;
    }
  }
  return counts;
}

/**
 * Reads AI decisions and the human decisions on them from the tables that
 * already store both, for one organization and one period. Read-only.
 */
@Injectable()
export class AiAuditCollector {
  constructor(private readonly dataSource: DataSource) {}

  async collect(
    orgId: string,
    period: AiAuditPeriod,
  ): Promise<Record<AiAuditCategory, AiAuditCounts>> {
    const [carePlanAlign, shiftSummary, incidents, validation, workflow] =
      await Promise.all([
        this.collectSuggestions(
          orgId,
          period,
          AiSuggestionType.CARE_PLAN_ALIGN,
        ),
        this.collectSuggestions(orgId, period, AiSuggestionType.SHIFT_SUMMARY),
        this.collectIncidentDetection(orgId, period),
        this.collectCarePlanValidation(orgId, period),
        this.collectWorkflowAutomation(orgId, period),
      ]);

    return {
      [AiAuditCategory.CARE_PLAN_ALIGN]: carePlanAlign,
      [AiAuditCategory.SHIFT_SUMMARY]: shiftSummary,
      [AiAuditCategory.INCIDENT_DETECTION]: incidents,
      [AiAuditCategory.CARE_PLAN_VALIDATION]: validation,
      [AiAuditCategory.WORKFLOW_AUTOMATION]: workflow,
    };
  }

  private async suggestionStatusRows(
    orgId: string,
    period: AiAuditPeriod,
    type: AiSuggestionType,
  ) {
    const rows = (await this.dataSource.query(
      `SELECT s.status AS key, COUNT(*)::int AS count
         FROM ai_suggestions s
        WHERE s.org_id = $1
          AND s.suggestion_type = $2
          AND s.created_at >= $3
          AND s.created_at < $4
        GROUP BY s.status`,
      [orgId, type, period.start, period.end],
    )) as CountRow[];
    return rows.map((row) => ({
      status: row.key,
      count: toNumber(row.count),
    }));
  }

  private async collectSuggestions(
    orgId: string,
    period: AiAuditPeriod,
    type: AiSuggestionType,
  ): Promise<AiAuditCounts> {
    return suggestionCountsFromStatuses(
      await this.suggestionStatusRows(orgId, period, type),
    );
  }

  /**
   * AI-raised incidents reviewed or dismissed by an admin, plus incidents a
   * person reported by hand on a shift the AI analysed without raising one.
   */
  private async collectIncidentDetection(
    orgId: string,
    period: AiAuditPeriod,
  ): Promise<AiAuditCounts> {
    const counts = suggestionCountsFromStatuses(
      await this.suggestionStatusRows(
        orgId,
        period,
        AiSuggestionType.INCIDENT_DETECTION,
      ),
    );

    const missed = (await this.dataSource.query(
      `SELECT COUNT(DISTINCT i.visit_id)::int AS count
         FROM shift_incidents i
         JOIN visits v ON v.id = i.visit_id
        WHERE i.org_id = $1
          AND i.created_at >= $2
          AND i.created_at < $3
          AND v.deleted_at IS NULL
          AND v.ai_validated_at IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM ai_suggestions s
             WHERE s.visit_id = i.visit_id
               AND s.suggestion_type = $4
          )`,
      [orgId, period.start, period.end, AiSuggestionType.INCIDENT_DETECTION],
    )) as Array<{ count: string | number }>;

    return addAuditCounts(counts, {
      falseNegatives: toNumber(missed?.[0]?.count),
    });
  }

  private async collectCarePlanValidation(
    orgId: string,
    period: AiAuditPeriod,
  ): Promise<AiAuditCounts> {
    const rows = (await this.dataSource.query(
      `SELECT
          CASE
            WHEN v.ai_validation_status = $4 THEN 'ERROR'
            WHEN v.ai_validation_status = $5 AND v.ai_validation_error IS NOT NULL THEN 'ERROR'
            WHEN v.ai_validation_status IN ($5, $6) THEN 'FLAGGED'
            WHEN v.ai_validation_status = $7 THEN 'PASSED'
            ELSE 'OTHER'
          END AS ai_outcome,
          v.status AS human_outcome,
          COUNT(*)::int AS count
         FROM visits v
        WHERE v.org_id = $1
          AND v.deleted_at IS NULL
          AND v.ai_validated_at >= $2
          AND v.ai_validated_at < $3
        GROUP BY 1, 2`,
      [
        orgId,
        period.start,
        period.end,
        AiValidationStatus.ERROR,
        AiValidationStatus.BYPASSED,
        AiValidationStatus.FAILED,
        AiValidationStatus.PASSED,
      ],
    )) as Array<{
      ai_outcome: ValidationOutcomeRow['aiOutcome'];
      human_outcome: string | null;
      count: string | number;
    }>;

    return validationCountsFromOutcomes(
      rows.map((row) => ({
        aiOutcome: row.ai_outcome,
        humanOutcome: row.human_outcome,
        count: toNumber(row.count),
      })),
    );
  }

  private async collectWorkflowAutomation(
    orgId: string,
    period: AiAuditPeriod,
  ): Promise<AiAuditCounts> {
    const rows = (await this.dataSource.query(
      `SELECT l.status AS key, COUNT(*)::int AS count
         FROM workflow_logs l
        WHERE l.org_id = $1
          AND l.triggered_at >= $2
          AND l.triggered_at < $3
        GROUP BY l.status`,
      [orgId, period.start, period.end],
    )) as CountRow[];

    return workflowCountsFromStatuses(
      rows.map((row) => ({ status: row.key, count: toNumber(row.count) })),
    );
  }
}
