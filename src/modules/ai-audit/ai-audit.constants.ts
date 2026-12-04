export enum AiAuditPeriodType {
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
}

export enum AiAuditRunStatus {
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export enum AiAuditTrigger {
  SCHEDULED = 'SCHEDULED',
  MANUAL = 'MANUAL',
}

/**
 * What the audit measures. Each category maps to a table that already holds
 * both the AI decision and the human decision on it:
 * - CARE_PLAN_ALIGN / SHIFT_SUMMARY / INCIDENT_DETECTION: `ai_suggestions`
 *   (accepted / edited / rejected / reviewed / dismissed by an admin).
 *   INCIDENT_DETECTION also counts manually reported `shift_incidents` on
 *   AI-analysed shifts the AI did not flag as false negatives.
 * - CARE_PLAN_VALIDATION: the AI documentation rule on `visits`
 *   (ai_validation_status / force submit) against the billing approve/reject.
 * - WORKFLOW_AUTOMATION: automated workflow bot runs (`workflow_logs`); it has
 *   no human verdict, so only its reliability (error rate) is reported.
 */
export enum AiAuditCategory {
  CARE_PLAN_ALIGN = 'CARE_PLAN_ALIGN',
  SHIFT_SUMMARY = 'SHIFT_SUMMARY',
  INCIDENT_DETECTION = 'INCIDENT_DETECTION',
  CARE_PLAN_VALIDATION = 'CARE_PLAN_VALIDATION',
  WORKFLOW_AUTOMATION = 'WORKFLOW_AUTOMATION',
}

export interface AiAuditCategoryConfig {
  label: string;
  /** A human verdict exists, so accuracy / precision can be computed. */
  humanReviewed: boolean;
  /** The AI can say "nothing wrong" and a human can confirm it. */
  observesTrueNegatives: boolean;
  /** Humans can record cases the AI missed. */
  observesFalseNegatives: boolean;
}

export const AI_AUDIT_CATEGORY_CONFIG: Record<
  AiAuditCategory,
  AiAuditCategoryConfig
> = {
  [AiAuditCategory.CARE_PLAN_ALIGN]: {
    label: 'Care plan alignment suggestions',
    humanReviewed: true,
    observesTrueNegatives: false,
    observesFalseNegatives: false,
  },
  [AiAuditCategory.SHIFT_SUMMARY]: {
    label: 'Shift summary suggestions',
    humanReviewed: true,
    observesTrueNegatives: false,
    observesFalseNegatives: false,
  },
  [AiAuditCategory.INCIDENT_DETECTION]: {
    label: 'Incident detection',
    humanReviewed: true,
    observesTrueNegatives: false,
    observesFalseNegatives: true,
  },
  [AiAuditCategory.CARE_PLAN_VALIDATION]: {
    label: 'Care plan validation rule',
    humanReviewed: true,
    observesTrueNegatives: true,
    observesFalseNegatives: true,
  },
  [AiAuditCategory.WORKFLOW_AUTOMATION]: {
    label: 'Workflow automation bots',
    humanReviewed: false,
    observesTrueNegatives: false,
    observesFalseNegatives: false,
  },
};

export const AI_AUDIT_CATEGORIES = Object.values(AiAuditCategory);

/** Weekly audit: Mondays at 06:00 server time, covering the previous Mon–Sun. */
export const AI_AUDIT_WEEKLY_CRON = '0 6 * * 1';
/** Monthly audit: the 1st at 06:00 server time, covering the previous month. */
export const AI_AUDIT_MONTHLY_CRON = '0 6 1 * *';

/** A RUNNING run older than this is treated as crashed and may be retried. */
export const AI_AUDIT_STALE_RUN_MS = 60 * 60 * 1000;

/** Findings are only raised once a category has at least this many cases. */
export const AI_AUDIT_MIN_SAMPLE = 5;
export const AI_AUDIT_LOW_ACCURACY_THRESHOLD = 0.8;
export const AI_AUDIT_LOW_PRECISION_THRESHOLD = 0.8;
export const AI_AUDIT_LOW_RECALL_THRESHOLD = 0.8;
export const AI_AUDIT_LOW_REVIEW_COVERAGE_THRESHOLD = 0.5;
export const AI_AUDIT_HIGH_ERROR_RATE_THRESHOLD = 0.1;
/** Accuracy drop (absolute, 0–1) versus the previous run that is flagged. */
export const AI_AUDIT_REGRESSION_THRESHOLD = 0.05;

export function isAiAuditSchedulerEnabled(): boolean {
  return process.env.AI_AUDIT_ENABLED?.trim().toLowerCase() !== 'false';
}
