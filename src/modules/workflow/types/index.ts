export enum WorkflowStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  DRAFT = 'DRAFT',
}

export enum TargetObject {
  VISIT = 'VISIT',
  USER = 'USER',
  PATIENT = 'PATIENT',
  CARE_COORDINATOR = 'CARE_COORDINATOR',
  GROUP = 'GROUP',
  /** Reserved: engine context not wired yet */
  TASK = 'TASK',
  /** Reserved: engine context not wired yet */
  ALERT = 'ALERT',
  /** Form template published / assigned to users */
  FORM_TEMPLATE = 'FORM_TEMPLATE',
  /** Generic form submission (non-care-plan) */
  FORM_SUBMISSION = 'FORM_SUBMISSION',
  /** Care plan lifecycle (created, updated, activated) */
  CARE_PLAN = 'CARE_PLAN',
  /** Explicit shift lifecycle (started, ended) */
  SHIFT = 'SHIFT',
  /** Shift documentation completeness */
  SHIFT_DOCUMENTATION = 'SHIFT_DOCUMENTATION',
  /** AI suggestion lifecycle (reserved for future AI module) */
  AI_SUGGESTION = 'AI_SUGGESTION',
}

export enum TriggerType {
  CREATION = 'CREATION',
  /** Any save/update to the target record (visit update path fires this every time) */
  UPDATE = 'UPDATE',
  /** Reserved until delete lifecycle is wired for the target */
  DELETION = 'DELETION',
  STATUS_CHANGE = 'STATUS_CHANGE',
  FIELD_UPDATE = 'FIELD_UPDATE',
  SCHEDULE = 'SCHEDULE',
  MANUAL = 'MANUAL',
  /** Form template saved as draft */
  DRAFT = 'DRAFT',
  /** Form template published to users/roles */
  PUBLISHED = 'PUBLISHED',
  /** Form submitted */
  SUBMITTED = 'SUBMITTED',
  /** Care plan activated for a shift */
  ACTIVATED = 'ACTIVATED',
  /** Shift started */
  STARTED = 'STARTED',
  /** Shift ended */
  ENDED = 'ENDED',
  /** Shift documentation incomplete */
  INCOMPLETE = 'INCOMPLETE',
  /** Shift documentation completed */
  COMPLETED = 'COMPLETED',
  /** AI suggestion generated (reserved for future AI module) */
  GENERATED = 'GENERATED',
  /** AI suggestion unresolved (reserved for future AI module) */
  UNRESOLVED = 'UNRESOLVED',
  /** DSP Task completed */
  TASK_COMPLETED = 'TASK_COMPLETED',
  /** DSP Task approved */
  TASK_APPROVED = 'TASK_APPROVED',
  /** DSP Task rejected */
  TASK_REJECTED = 'TASK_REJECTED',
}

export enum StepType {
  TRIGGER = 'TRIGGER',
  CONDITION = 'CONDITION',
  UPDATE_RECORD = 'UPDATE_RECORD',
  CREATE_NOTIFICATION = 'CREATE_NOTIFICATION',
  CREATE_TASK = 'CREATE_TASK',
  CREATE_ACTION_ITEM = 'CREATE_ACTION_ITEM',
  ASSIGN_FORMS = 'ASSIGN_FORMS',
  SEND_MESSAGE = 'SEND_MESSAGE',
  ASSIGN_GROUP = 'ASSIGN_GROUP',
  SCHEDULE = 'SCHEDULE',
}

/** Role keys stored in SEND_MESSAGE step `recipientRoleIds`. */
export const WORKFLOW_MESSAGE_RECIPIENT_ROLES = {
  ALL_USERS: 'ALL_USERS',
  DSP: 'DSP',
  ADMIN: 'ADMIN',
  CARE_COORDINATOR: 'CARE_COORDINATOR',
} as const;

export enum WorkflowLogStatus {
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
  SCHEDULED = 'SCHEDULED',
  WAITING = 'WAITING',
}

export enum WorkflowScheduledJobStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export enum WorkflowScheduleTiming {
  DELAY = 'delay',
  SPECIFIC_TIME = 'specific_time',
}

/* ─── Structured business event payloads ───────────────────────────────────── */

export interface FormTemplateAssignedPayload {
  templateId: string;
  templateVersionId: string;
  templateName: string;
  templateType: string;
  templateStatus?: string;
  targetAudience: string;
  /** Role ids kept for backward compatibility */
  userRoles: string[];
  /** Human-readable role slugs for workflow conditions */
  userRoleSlugs?: string[];
  /** Human-readable role names for logs/debugging */
  userRoleNames?: string[];
  targetEntityIds: string[];
  publishedAt: Date;
}

export interface FormSubmissionPayload {
  submissionId: string;
  templateId: string;
  templateVersionId: string;
  templateType: string;
  entityType: string | null;
  entityId: string | null;
  submittedById: string | null;
  status: string;
}

export interface CarePlanActivatedPayload {
  snapshotId: string;
  visitId: string;
  clientId: string;
  sourceCarePlanVersion: string | null;
  createdByUserId: string;
}

export interface ShiftEventPayload {
  visitId: string;
  dspId: string;
  clientId: string;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface ShiftDocumentationPayload {
  visitId: string;
  clientId: string;
  dspId: string;
  documentationStatus: string;
}

export interface AiSuggestionPayload {
  suggestionId: string;
  visitId?: string;
  clientId?: string;
  suggestionType: string;
  status: string;
}

export interface TaskEventPayload {
  taskId: string;
  taskType: string;
  orgId: string;
  status: string;
  assignedToId?: string;
  assignedGroupId?: string;
  dspId?: string;
  clientId?: string;
  shiftId?: string;
}
