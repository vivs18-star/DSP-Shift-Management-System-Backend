export interface LlmUsageSummaryRow {
  calls: number;
  failures: number;
  failureRatePct: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgTokensPerCall: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  estCost: number | null;
  firstAt: string | null;
  lastAt: string | null;
}

export interface FeatureSummaryRow extends LlmUsageSummaryRow {
  feature: string;
  featureLabel: string;
  featureArea: string;
}

export interface FeatureAreaSummaryRow extends LlmUsageSummaryRow {
  featureArea: string;
}

export interface UserSummaryRow extends LlmUsageSummaryRow {
  userId: string | null;
  userLabel: string;
}

export interface ModelSummaryRow extends LlmUsageSummaryRow {
  provider: string;
  modelId: string;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  pricedCallsPct: number;
}

export interface DailyAreaPoint {
  day: string;
  featureArea: string;
  totalTokens: number;
}

export interface DailyStatusPoint {
  day: string;
  status: string;
  calls: number;
}

export interface LlmUsageDashboard {
  kpis: LlmUsageSummaryRow;
  dailyTokensByArea: DailyAreaPoint[];
  dailyTokensByFeature: DailyAreaPoint[];
  dailyCallsByStatus: DailyStatusPoint[];
  byFeatureArea: FeatureAreaSummaryRow[];
  byFeature: FeatureSummaryRow[];
  byUser: UserSummaryRow[];
  byModel: ModelSummaryRow[];
  reliability: {
    statusByFeature: { featureLabel: string; status: string; calls: number }[];
    errors: { featureLabel: string; errorCategory: string; count: number }[];
    latencyByFeature: {
      featureLabel: string;
      p50: number | null;
      p90: number | null;
      p95: number | null;
      p99: number | null;
    }[];
    missingTokenCalls: number;
  };
}

export interface LlmUsageRecordRow {
  id: string;
  requestedAt: string;
  feature: string;
  featureLabel: string;
  featureArea: string;
  provider: string;
  modelId: string;
  requestStatus: string;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedInputCost: number | null;
  estimatedOutputCost: number | null;
  estimatedTotalCost: number | null;
  errorCategory: string | null;
  correlationId: string | null;
  callerUserId: string | null;
  userLabel: string;
}

export interface LlmUsageRecordsPage {
  items: LlmUsageRecordRow[];
  total: number;
  page: number;
  limit: number;
}

export interface LlmUsageFilterOptions {
  features: string[];
  models: string[];
  statuses: string[];
  users: { id: string; label: string }[];
}
