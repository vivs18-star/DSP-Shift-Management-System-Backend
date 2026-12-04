import {
  annotateSchemaFieldSupport,
  canDiscardVersion,
  findUnsupportedFields,
  getUnsupportedFieldsPublishError,
  isSupportedFormFieldType,
  normalizeVersionNotes,
} from './form-template-version.util';
import type { FormTemplateSchema } from '../form-template.types';

function schemaWith(types: string[]): FormTemplateSchema {
  return {
    fields: types.map((type, index) => ({
      id: `f${index}`,
      type,
      label: `Field ${index}`,
      required: false,
      order: index,
    })),
  } as unknown as FormTemplateSchema;
}

describe('form template version utils', () => {
  it('normalizes notes', () => {
    expect(normalizeVersionNotes(undefined)).toBeUndefined();
    expect(normalizeVersionNotes(null)).toBeNull();
    expect(normalizeVersionNotes('   ')).toBeNull();
    expect(normalizeVersionNotes('  Fixed labels ')).toBe('Fixed labels');
  });

  it('recognises supported field types', () => {
    expect(isSupportedFormFieldType('text')).toBe(true);
    expect(isSupportedFormFieldType('file_upload')).toBe(true);
    expect(isSupportedFormFieldType('rating')).toBe(false);
    expect(isSupportedFormFieldType(undefined)).toBe(false);
  });

  it('flags unsupported fields without dropping them', () => {
    const schema = schemaWith(['text', 'rating']);
    const annotated = annotateSchemaFieldSupport(schema);
    expect(annotated.fields).toHaveLength(2);
    expect(annotated.fields[0].supported).toBe(true);
    expect(annotated.fields[1].supported).toBe(false);
    expect(findUnsupportedFields(schema)).toEqual([
      { id: 'f1', type: 'rating', label: 'Field 1' },
    ]);
  });

  it('handles missing schemas gracefully', () => {
    expect(annotateSchemaFieldSupport(null).fields).toEqual([]);
    expect(findUnsupportedFields(undefined)).toEqual([]);
  });

  it('builds a publish error only for unsupported types', () => {
    expect(getUnsupportedFieldsPublishError(schemaWith(['text']))).toBeNull();
    expect(
      getUnsupportedFieldsPublishError(schemaWith(['text', 'rating'])),
    ).toBe('Unsupported field type cannot be published: Field 1 (rating)');
  });

  it('only allows discarding drafts', () => {
    expect(canDiscardVersion('DRAFT')).toBe(true);
    expect(canDiscardVersion('PUBLISHED')).toBe(false);
    expect(canDiscardVersion('RETIRED')).toBe(false);
  });
});
