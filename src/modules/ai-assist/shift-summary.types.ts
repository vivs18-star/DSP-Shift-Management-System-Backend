export type ShiftSummaryTone = 'brief' | 'professional' | 'detailed';

export interface ShiftSummaryRequestContext {
  orgId: string;
  userId?: string;
}

export interface ShiftSummaryUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  latency_s?: number;
  model?: string;
}

export type ClientNotePeriod =
  | 'weekly'
  | 'monthly'
  | 'daily'
  | 'shift'
  | 'range';
export type ClientNoteDetail = 'quick' | 'detailed' | 'full';
export type ClientNoteSource =
  | 'shift_notes'
  | 'goal_comments'
  | 'chat_messages'
  | 'shift_notes_and_goal_comments';

export interface ClientNotePeriodSummary {
  label: string;
  start: string;
  end: string;
  shift_count: number;
  summary: string;
}

export interface ClientNoteSummaryResponse {
  periods: ClientNotePeriodSummary[];
  usage?: ShiftSummaryUsage;
}

export type ClientNoteSummarySourceKind =
  | 'shift_notes'
  | 'goal_comments'
  | 'chat_messages';

export interface ClientNoteSummaryRequestBody {
  client_id: string;
  dsp_ids?: string[];
  start_date: string;
  end_date: string;
  period: ClientNotePeriod;
  detail: ClientNoteDetail;
  source?: ClientNoteSource;
  sources?: ClientNoteSummarySourceKind[];
  /**
   * MED-BUG-34: IANA zone the AI service labels note dates in (`AT TIME
   * ZONE`). Without it dates were bucketed and labeled in UTC.
   */
  timezone?: string;
}

export interface SummariseResponse {
  shift_id: string;
  client_name: string;
  shift_status: string;
  summary: string;
  fields?: Record<string, unknown>;
  usage?: ShiftSummaryUsage;
}

export interface CarePlanValidationResponse {
  shift_id: string;
  confidence_score: 'High' | 'Medium' | 'Low';
  care_plan_coverage: Record<string, boolean>;
  usage?: ShiftSummaryUsage;
}

export type AiAssistShiftSummaryResponse = SummariseResponse;

export interface BatchSummariseResponse {
  results: SummariseResponse[];
  total_shifts: number;
  total_tokens: number;
  total_latency_s: number;
}

export interface HealthResponse {
  status: string;
  model?: string;
  version?: string;
  database?: string;
}

export interface BlurBlankDetectResponse {
  is_blank: boolean;
  is_blurry: boolean;
  is_blur_or_blank: boolean;
  placeholder_score: number;
  variance: number;
  edge_ratio: number;
  laplacian_variance: number;
  latency_ms: number;
}

export interface RephraseTextResponse {
  original_text: string;
  rephrased_text: string;
  usage?: ShiftSummaryUsage;
}

export type ShiftNoteGenerateMode = 'rewrite' | 'append';

export interface ShiftNoteGenerateResponse {
  shift_id: string;
  notes: string;
  mode?: ShiftNoteGenerateMode;
  nothing_new?: boolean;
  usage?: ShiftSummaryUsage;
}

export interface IncidentDetectResponse {
  incident_detected: boolean;
  incident_severity: string;
  confidence: number;
  incident_type: string[];
  incident_summary: string;
  recommended_admin_review: boolean;
  suggested_next_step: string;
}

export type ClientChecklistCategory =
  | 'DESIRED_OUTCOMES_GOALS'
  | 'SUPPORT_NEEDS_ADL_IADL'
  | 'CHECKLIST';

/**
 * The model service still classifies into the retired `Goals` / `Support Needs`
 * keys, so responses are normalised on the way in.
 */
export type ClientChecklistCategoryFromModel =
  | ClientChecklistCategory
  | 'GOALS'
  | 'SUPPORT_NEEDS';

export type ClientChecklistFrequencyKind =
  | 'ONCE_PER_SHIFT'
  | 'DAILY'
  | 'WEEKLY'
  | 'EVERY_N_HOURS'
  | 'N_TIMES_PER_DAY';

export interface ClientChecklistDocumentInput {
  file_id: string;
  category: string;
  filename: string;
  text: string;
}

export interface ClientChecklistExistingItem {
  label: string;
  category?: string;
}

export interface ClientChecklistGenerateRequestBody {
  client_id: string;
  client_name?: string;
  documents: ClientChecklistDocumentInput[];
  existing_items: ClientChecklistExistingItem[];
}

export interface ClientChecklistSuggestion {
  label: string;
  category: ClientChecklistCategoryFromModel;
  actionable: boolean;
  frequency_kind: ClientChecklistFrequencyKind;
  interval_hours?: number | null;
  times_per_day?: number | null;
  comment_required: boolean;
  time_required: boolean;
  confidence: number;
  source_file_id: string;
  source_filename: string;
  source_category: string;
  evidence_excerpt: string;
  rationale: string;
}

export interface ClientChecklistGenerateResponse {
  suggestions: ClientChecklistSuggestion[];
  usage?: ShiftSummaryUsage;
}

export type ShiftFormFieldSection =
  | 'timing'
  | 'location'
  | 'checklist'
  | 'notes'
  | 'acknowledgment'
  | 'other';

export type ShiftFormFieldValueType =
  | 'boolean'
  | 'string'
  | 'number'
  | 'date'
  | 'time'
  | 'checklist_item';

export interface ShiftFormFieldSpec {
  key: string;
  label: string;
  section: ShiftFormFieldSection;
  value_type: ShiftFormFieldValueType;
  required?: boolean;
  comment_required?: boolean;
  time_required?: boolean;
}

export interface ShiftFormDefinition {
  schema_version: '2.0';
  dsp_id: string;
  client_id: string;
  timezone?: string;
  definition_hash?: string;
  fields: ShiftFormFieldSpec[];
}

export type ShiftFormExtractionState =
  | 'observed'
  | 'blank'
  | 'unreadable'
  | 'not_present'
  | 'ambiguous'
  | 'conflicting';

export interface ExtractedShiftFormField {
  key: string;
  value: unknown;
  values: Record<string, unknown> | null;
  state: ShiftFormExtractionState;
  confidence: number;
  source: string;
}

export interface ShiftFormExtractionSummary {
  page_count: number;
  definition_hash: string | null;
  review_required: boolean;
  warnings: string[];
}

export interface ShiftFormExtractionResponse {
  schema_version: '2.0';
  dsp_id: string;
  client_id: string;
  summary: ShiftFormExtractionSummary;
  fields: ExtractedShiftFormField[];
  usage?: ShiftSummaryUsage;
}

export interface EmergencyPlanMatchCandidatePayload {
  plan_id: string;
  name: string;
  match_hints: string;
}

export interface EmergencyPlanMatchRequestBody {
  dsp_statement: string;
  candidates: EmergencyPlanMatchCandidatePayload[];
}

export interface EmergencyPlanRankedMatchPayload {
  plan_id: string;
  match_percent: number;
}

export interface EmergencyPlanMatchResponse {
  emergency_category: string | null;
  matched_plan_id: string | null;
  match_percent?: number | null;
  ranked_matches?: EmergencyPlanRankedMatchPayload[];
  usage?: ShiftSummaryUsage;
}
