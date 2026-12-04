import { TargetObject } from '@modules/workflow/types';

export type WorkflowVariableType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'enum'
  | 'object';

export interface WorkflowVariableDefinition {
  key: string;
  label: string;
  type: WorkflowVariableType;
  group: string;
}

type VariableSpec = Omit<WorkflowVariableDefinition, 'key'> & {
  path: string;
};

const TARGET_VARIABLE_SPECS: Record<TargetObject, VariableSpec[]> = {
  [TargetObject.VISIT]: [
    {
      path: 'visit.status',
      label: 'Shift Status',
      type: 'enum',
      group: 'Shift',
    },
    {
      path: 'visit.scheduledStartAt',
      label: 'Scheduled Start Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'visit.scheduledEndAt',
      label: 'Scheduled End Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'visit.startedAt',
      label: 'Actual Start Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'visit.endedAt',
      label: 'Actual End Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'visit.notes',
      label: 'Shift Notes',
      type: 'string',
      group: 'Shift',
    },
  ],
  [TargetObject.USER]: [
    {
      path: 'user.firstName',
      label: 'User First Name',
      type: 'string',
      group: 'User',
    },
    {
      path: 'user.lastName',
      label: 'User Last Name',
      type: 'string',
      group: 'User',
    },
    { path: 'user.email', label: 'User Email', type: 'string', group: 'User' },
    { path: 'user.status', label: 'User Status', type: 'enum', group: 'User' },
  ],
  [TargetObject.PATIENT]: [
    {
      path: 'client.firstName',
      label: 'Client First Name',
      type: 'string',
      group: 'Client',
    },
    {
      path: 'client.lastName',
      label: 'Client Last Name',
      type: 'string',
      group: 'Client',
    },
    {
      path: 'client.email',
      label: 'Client Email',
      type: 'string',
      group: 'Client',
    },
    {
      path: 'client.phone',
      label: 'Client Phone',
      type: 'string',
      group: 'Client',
    },
    {
      path: 'client.status',
      label: 'Client Status',
      type: 'enum',
      group: 'Client',
    },
    {
      path: 'client.assignedDSP',
      label: 'Assigned DSP',
      type: 'string',
      group: 'Client',
    },
  ],
  [TargetObject.CARE_COORDINATOR]: [
    {
      path: 'careCoordinator.firstName',
      label: 'Care Coordinator First Name',
      type: 'string',
      group: 'Care Coordinator',
    },
    {
      path: 'careCoordinator.lastName',
      label: 'Care Coordinator Last Name',
      type: 'string',
      group: 'Care Coordinator',
    },
    {
      path: 'careCoordinator.email',
      label: 'Care Coordinator Email',
      type: 'string',
      group: 'Care Coordinator',
    },
    {
      path: 'careCoordinator.phone',
      label: 'Care Coordinator Phone',
      type: 'string',
      group: 'Care Coordinator',
    },
  ],
  [TargetObject.GROUP]: [
    { path: 'group.name', label: 'Group Name', type: 'string', group: 'Group' },
    {
      path: 'group.status',
      label: 'Group Status',
      type: 'enum',
      group: 'Group',
    },
  ],
  [TargetObject.TASK]: [],
  [TargetObject.ALERT]: [],
  [TargetObject.FORM_TEMPLATE]: [
    {
      path: 'template.templateName',
      label: 'Template Name',
      type: 'string',
      group: 'Template',
    },
    {
      path: 'template.templateType',
      label: 'Template Type',
      type: 'string',
      group: 'Template',
    },
    {
      path: 'template.publishedAt',
      label: 'Published At',
      type: 'date',
      group: 'Template',
    },
  ],
  [TargetObject.FORM_SUBMISSION]: [
    {
      path: 'submission.formName',
      label: 'Form Name',
      type: 'string',
      group: 'Submission',
    },
    {
      path: 'submission.submittedAt',
      label: 'Submitted At',
      type: 'date',
      group: 'Submission',
    },
    {
      path: 'submission.status',
      label: 'Submission Status',
      type: 'enum',
      group: 'Submission',
    },
  ],
  [TargetObject.CARE_PLAN]: [
    {
      path: 'carePlan.sourceCarePlanVersion',
      label: 'Source Care Plan Version',
      type: 'string',
      group: 'Care Plan',
    },
  ],
  [TargetObject.SHIFT]: [
    {
      path: 'shift.startTime',
      label: 'Shift Start Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'shift.endTime',
      label: 'Shift End Time',
      type: 'date',
      group: 'Shift',
    },
    {
      path: 'shift.status',
      label: 'Shift Status',
      type: 'enum',
      group: 'Shift',
    },
  ],
  [TargetObject.SHIFT_DOCUMENTATION]: [
    {
      path: 'documentation.documentationStatus',
      label: 'Documentation Status',
      type: 'enum',
      group: 'Documentation',
    },
    {
      path: 'documentation.daysIncomplete',
      label: 'Days Incomplete',
      type: 'number',
      group: 'Documentation',
    },
  ],
  [TargetObject.AI_SUGGESTION]: [
    {
      path: 'suggestion.suggestionType',
      label: 'Suggestion Type',
      type: 'string',
      group: 'Suggestion',
    },
    {
      path: 'suggestion.status',
      label: 'Suggestion Status',
      type: 'enum',
      group: 'Suggestion',
    },
  ],
};

const TARGET_ALIASES: Record<string, TargetObject> = {
  CLIENT: TargetObject.PATIENT,
  PATIENT: TargetObject.PATIENT,
  VISIT: TargetObject.VISIT,
  USER: TargetObject.USER,
  CARE_COORDINATOR: TargetObject.CARE_COORDINATOR,
  CARECOORDINATOR: TargetObject.CARE_COORDINATOR,
  GROUP: TargetObject.GROUP,
  FORM_TEMPLATE: TargetObject.FORM_TEMPLATE,
  FORM_SUBMISSION: TargetObject.FORM_SUBMISSION,
  SUBMISSION: TargetObject.FORM_SUBMISSION,
  CARE_PLAN: TargetObject.CARE_PLAN,
  SHIFT: TargetObject.SHIFT,
  SHIFT_DOCUMENTATION: TargetObject.SHIFT_DOCUMENTATION,
  AI_SUGGESTION: TargetObject.AI_SUGGESTION,
};

export function normalizeVariableTargetObject(
  targetObject: string | TargetObject,
): TargetObject | null {
  if (!targetObject) return null;
  return TARGET_ALIASES[String(targetObject).trim().toUpperCase()] ?? null;
}

export function getWorkflowVariablesForTarget(
  targetObject: TargetObject,
): WorkflowVariableDefinition[] {
  const definitions = TARGET_VARIABLE_SPECS[targetObject] ?? [];
  return definitions.map(({ path, ...rest }) => ({
    key: path,
    ...rest,
  }));
}
