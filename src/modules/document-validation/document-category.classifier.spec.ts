import { classifyDocumentCategory } from './document-category.classifier';
import { DocumentValidationVerdict } from './document-validation.types';

describe('classifyDocumentCategory', () => {
  it('matches when the filename names the category', () => {
    const result = classifyDocumentCategory({
      category: 'ISP',
      originalFilename: 'John_ISP_2026.pdf',
      mimeType: 'application/pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MATCH);
  });

  it('matches on a known synonym of the category', () => {
    const result = classifyDocumentCategory({
      category: 'Medications',
      originalFilename: 'pharmacy-rx-list.pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MATCH);
  });

  it('matches on tags as well as the filename', () => {
    const result = classifyDocumentCategory({
      category: 'Care Plan',
      originalFilename: 'upload_123.pdf',
      tags: ['care-plan'],
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MATCH);
  });

  it('matches on a word of an org-specific category name', () => {
    const result = classifyDocumentCategory({
      category: 'Guardianship Papers',
      originalFilename: 'guardianship order.pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MATCH);
  });

  it('flags a file that clearly belongs to another category', () => {
    const result = classifyDocumentCategory({
      category: 'ISP',
      originalFilename: 'MedicationList.pdf',
      mimeType: 'application/pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MISMATCH);
    expect(result.suggestedCategory).toBe('Medication');
  });

  it('flags a non-image file in an image category', () => {
    const result = classifyDocumentCategory({
      category: 'Photos',
      originalFilename: 'abc.pdf',
      mimeType: 'application/pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.MISMATCH);
  });

  it('is uncertain when the metadata says nothing', () => {
    const result = classifyDocumentCategory({
      category: 'Insurance',
      originalFilename: 'scan_001.pdf',
      mimeType: 'application/pdf',
    });
    expect(result.verdict).toBe(DocumentValidationVerdict.UNCERTAIN);
    expect(result.suggestedCategory).toBeNull();
  });
});
