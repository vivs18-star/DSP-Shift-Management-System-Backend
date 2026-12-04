import type {
  FormField,
  FormFieldType,
  FormTemplateSchema,
} from '../form-template.types';

/** Maximum length accepted for version notes. */
export const VERSION_NOTES_MAX_LENGTH = 2000;

/** Field types the form renderer knows how to display. */
export const SUPPORTED_FORM_FIELD_TYPES: ReadonlySet<FormFieldType> =
  new Set<FormFieldType>([
    'text',
    'textarea',
    'number',
    'checkbox',
    'radio',
    'select',
    'date',
    'time',
    'signature',
    'section_header',
    'file_upload',
    'instructions',
  ]);

export function isSupportedFormFieldType(type: unknown): type is FormFieldType {
  return (
    typeof type === 'string' &&
    SUPPORTED_FORM_FIELD_TYPES.has(type as FormFieldType)
  );
}

/**
 * Normalizes version notes: trims whitespace and turns empty strings into
 * null. `undefined` stays `undefined` so callers can tell "not provided"
 * apart from "cleared".
 */
export function normalizeVersionNotes(
  notes: string | null | undefined,
): string | null | undefined {
  if (notes === undefined) return undefined;
  if (notes === null) return null;
  const trimmed = String(notes).trim();
  return trimmed === '' ? null : trimmed;
}

export interface UnsupportedFieldInfo {
  id: string;
  type: string;
  label: string;
}

function schemaFields(
  schema: FormTemplateSchema | null | undefined,
): FormField[] {
  const fields: unknown = schema?.fields;
  return Array.isArray(fields) ? (fields as FormField[]) : [];
}

/** Lists the fields of a schema whose type the renderer does not support. */
export function findUnsupportedFields(
  schema: FormTemplateSchema | null | undefined,
): UnsupportedFieldInfo[] {
  const fields = schemaFields(schema);
  return fields
    .filter((field) => !isSupportedFormFieldType(field?.type))
    .map((field) => ({
      id: String(field?.id ?? ''),
      type: String(field?.type ?? ''),
      label: typeof field?.label === 'string' ? field.label : '',
    }));
}

/**
 * Error message for publishing a schema that contains unsupported field
 * types, or null when every field type is supported.
 */
export function getUnsupportedFieldsPublishError(
  schema: FormTemplateSchema | null | undefined,
): string | null {
  const unsupported = findUnsupportedFields(schema);
  if (unsupported.length === 0) return null;
  const names = unsupported
    .map((field) =>
      field.label.trim()
        ? `${field.label.trim()} (${field.type || 'unknown'})`
        : field.type || 'unknown',
    )
    .join(', ');
  return `Unsupported field type${
    unsupported.length === 1 ? '' : 's'
  } cannot be published: ${names}`;
}

/**
 * Whether a version may be discarded (hard deleted). Only drafts can be;
 * published or retired versions may be referenced by submissions.
 */
export function canDiscardVersion(status: string): boolean {
  return status === 'DRAFT';
}

export type SnapshotField = FormField & { supported: boolean };

/**
 * Returns a copy of the schema where every field carries a `supported` flag
 * so clients can render a friendly message for unknown field types instead
 * of failing.
 */
export function annotateSchemaFieldSupport(
  schema: FormTemplateSchema | null | undefined,
): { fields: SnapshotField[] } {
  const fields = schemaFields(schema);
  return {
    ...(schema ?? {}),
    fields: fields.map((field) => ({
      ...field,
      supported: isSupportedFormFieldType(field?.type),
    })),
  };
}
