export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'checkbox'
  | 'radio'
  | 'select'
  | 'date'
  | 'time'
  | 'signature'
  | 'section_header'
  | 'file_upload'
  | 'instructions';

export type FormLayoutTextAlign = 'left' | 'center' | 'right';
export type FormSectionHeadingLevel = 'h2' | 'h3' | 'h4';
export type FormInstructionsTone = 'default' | 'info' | 'warning' | 'success';
export type FormChoiceLayout = 'vertical' | 'horizontal';
export type FormDateFormat =
  | 'MM/DD/YYYY'
  | 'DD/MM/YYYY'
  | 'YYYY-MM-DD'
  | 'MM-DD-YYYY'
  | 'DD-MM-YYYY';

export interface FormField {
  id: string;
  type: FormFieldType;
  label: string;
  placeholder?: string;
  helpText?: string;
  required: boolean;
  /** Used by radio, select. Each entry is either a plain string (label = value)
   *  or an object with separate display label and stored value. */
  options?: Array<string | { label: string; value: string }>;
  appearance?: {
    textAlign?: FormLayoutTextAlign;
    headingLevel?: FormSectionHeadingLevel;
    tone?: FormInstructionsTone;
    choiceLayout?: FormChoiceLayout;
    selectMultiple?: boolean;
    selectSearchable?: boolean;
    dateFormat?: FormDateFormat;
  };
  order: number;
  validations?: {
    minLength?: number;
    maxLength?: number;
    min?: number;
    max?: number;
    minDate?: string;
    maxDate?: string;
    minTime?: string;
    maxTime?: string;
    timeStep?: number;
    accept?: string;
    maxFileSizeMb?: number;
    maxFiles?: number;
    signatureColor?: string;
    signatureBackground?: string;
  };
}

export interface FormTemplateSchema {
  fields: FormField[];
}

/**
 * Answer value for a single form field.
 * - string  → text, textarea, date, time, signature, radio, select
 * - number  → number
 * - boolean → legacy/simple checkbox answers
 * - string[] → checkbox, multi-select, file_upload file IDs
 * section_header and instructions are display-only; no answer is stored.
 */
export type FormFieldAnswerValue = string | number | boolean | string[];

/** Map of fieldId → answer value, stored as jsonb in form_submissions.data */
export type FormSubmissionData = Record<string, FormFieldAnswerValue>;
