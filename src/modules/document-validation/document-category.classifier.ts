import { DocumentValidationVerdict } from './document-validation.types';

export interface ClassifiableDocument {
  /** Category the file was uploaded as (client file type name or document type). */
  category: string;
  originalFilename: string;
  mimeType?: string | null;
  tags?: string[] | null;
}

export interface ClassificationResult {
  verdict: DocumentValidationVerdict;
  /** 0..1 — how sure the bot is about the verdict. */
  confidence: number;
  reason: string;
  /** Known category the file looks like instead, for MISMATCH verdicts. */
  suggestedCategory: string | null;
}

interface KnownCategory {
  label: string;
  /** Normalized phrases (lowercase, single spaces). */
  keywords: string[];
}

/**
 * Common document categories and the words that identify them in a filename
 * or tag. Orgs name their own client file types, so these are used to read
 * both the category name and the file.
 */
export const KNOWN_DOCUMENT_CATEGORIES: KnownCategory[] = [
  {
    label: 'ISP',
    keywords: [
      'isp',
      'individual support plan',
      'individual service plan',
      'support plan',
    ],
  },
  {
    label: 'Care Plan',
    keywords: ['care plan', 'careplan', 'plan of care'],
  },
  {
    label: 'Medication',
    keywords: [
      'medication',
      'medications',
      'med list',
      'meds',
      'prescription',
      'prescriptions',
      'rx',
      'pharmacy',
    ],
  },
  {
    label: 'Assessment',
    keywords: ['assessment', 'assessments', 'evaluation', 'eval'],
  },
  {
    label: 'Consent',
    keywords: [
      'consent',
      'authorization',
      'release of information',
      'roi',
      'hipaa',
    ],
  },
  {
    label: 'Insurance',
    keywords: ['insurance', 'medicaid', 'medicare'],
  },
  {
    label: 'Identification',
    keywords: [
      'id card',
      'identification',
      'drivers license',
      'driver license',
      'passport',
      'birth certificate',
      'social security',
    ],
  },
  {
    label: 'Incident Report',
    keywords: ['incident', 'incident report', 'injury'],
  },
  {
    label: 'Behavior Plan',
    keywords: ['behavior', 'behaviour', 'bsp', 'pbsp'],
  },
  {
    label: 'Medical Record',
    keywords: [
      'medical',
      'physician',
      'doctor',
      'lab',
      'labs',
      'diagnosis',
      'immunization',
      'immunizations',
    ],
  },
  {
    label: 'Invoice',
    keywords: ['invoice', 'invoices', 'billing', 'receipt'],
  },
  {
    label: 'Certification',
    keywords: ['certificate', 'certification', 'cpr', 'first aid'],
  },
  {
    label: 'Background Check',
    keywords: ['background check', 'background', 'fingerprint'],
  },
  {
    label: 'Emergency Plan',
    keywords: ['emergency', 'evacuation', 'safety plan'],
  },
  {
    label: 'Shift Form',
    keywords: ['shift form', 'timesheet', 'time sheet'],
  },
];

/** Words that say nothing about what a document is. */
const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'form',
  'forms',
  'doc',
  'docs',
  'document',
  'documents',
  'file',
  'files',
  'copy',
  'scan',
  'scanned',
  'final',
  'draft',
  'new',
  'old',
  'version',
  'pdf',
  'signed',
  'client',
  'other',
  'misc',
  'record',
  'records',
  'report',
  'reports',
  'plan',
  'plans',
]);

const IMAGE_CATEGORY_WORDS = ['photo', 'photos', 'image', 'images', 'picture'];

/** Lowercase, split camelCase and digits, keep only letters/digits, pad with spaces. */
export function normalizeDocumentText(value: string): string {
  const spaced = value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return spaced ? ` ${spaced} ` : ' ';
}

function containsPhrase(text: string, phrase: string): boolean {
  return text.includes(` ${phrase} `);
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[a-z0-9]{1,5}$/i, '');
}

function significantTokens(text: string): string[] {
  return text
    .trim()
    .split(' ')
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    .filter((token) => !/^\d+$/.test(token));
}

function tokenVariants(token: string): string[] {
  return token.endsWith('s')
    ? [token, token.slice(0, -1)]
    : [token, `${token}s`];
}

function knownCategoriesFor(normalizedCategory: string): KnownCategory[] {
  return KNOWN_DOCUMENT_CATEGORIES.filter(
    (known) =>
      containsPhrase(
        normalizedCategory,
        normalizeDocumentText(known.label).trim(),
      ) ||
      known.keywords.some((keyword) =>
        containsPhrase(normalizedCategory, keyword),
      ),
  );
}

function keywordHits(text: string, known: KnownCategory): number {
  return known.keywords.filter((keyword) => containsPhrase(text, keyword))
    .length;
}

/**
 * Deterministic check that a file fits the category it was uploaded as. It
 * reads only metadata (filename, tags, MIME type); it never opens the file.
 *
 * - MATCH: the file names its category (or a known synonym of it).
 * - MISMATCH: the file clearly names a different known category, or an
 *   image category holds a non-image file.
 * - UNCERTAIN: nothing in the metadata settles it.
 */
export function classifyDocumentCategory(
  doc: ClassifiableDocument,
): ClassificationResult {
  const category = doc.category?.trim() ?? '';
  const normalizedCategory = normalizeDocumentText(category);
  const docText = normalizeDocumentText(
    [stripExtension(doc.originalFilename ?? ''), ...(doc.tags ?? [])].join(
      ' ',
    ),
  );

  const categoryKnown = knownCategoriesFor(normalizedCategory);
  const knownHit = categoryKnown.find((known) => keywordHits(docText, known));
  if (knownHit) {
    return {
      verdict: DocumentValidationVerdict.MATCH,
      confidence: 0.9,
      reason: `File name or tags mention "${knownHit.label}", which fits the category "${category}".`,
      suggestedCategory: null,
    };
  }

  const docTokens = new Set(docText.trim().split(' '));
  const ownToken = significantTokens(normalizedCategory).find((token) =>
    tokenVariants(token).some((variant) => docTokens.has(variant)),
  );
  if (ownToken) {
    return {
      verdict: DocumentValidationVerdict.MATCH,
      confidence: 0.75,
      reason: `File name or tags contain "${ownToken}" from the category "${category}".`,
      suggestedCategory: null,
    };
  }

  const otherCandidates = KNOWN_DOCUMENT_CATEGORIES.filter(
    (known) => !categoryKnown.includes(known),
  )
    .map((known) => ({ known, hits: keywordHits(docText, known) }))
    .filter((candidate) => candidate.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  if (otherCandidates.length > 0) {
    const best = otherCandidates[0];
    const ambiguous =
      otherCandidates.length > 1 && otherCandidates[1].hits === best.hits;
    return {
      verdict: DocumentValidationVerdict.MISMATCH,
      confidence: ambiguous ? 0.6 : best.hits >= 2 ? 0.85 : 0.7,
      reason: `File looks like "${best.known.label}" but was uploaded as "${category}".`,
      suggestedCategory: best.known.label,
    };
  }

  const imageCategory = IMAGE_CATEGORY_WORDS.some((word) =>
    containsPhrase(normalizedCategory, word),
  );
  const mime = doc.mimeType?.trim().toLowerCase();
  if (imageCategory && mime && !mime.startsWith('image/')) {
    return {
      verdict: DocumentValidationVerdict.MISMATCH,
      confidence: 0.65,
      reason: `Category "${category}" expects an image, but the file is ${mime}.`,
      suggestedCategory: null,
    };
  }

  return {
    verdict: DocumentValidationVerdict.UNCERTAIN,
    confidence: 0.3,
    reason: `File name and tags give no evidence for or against "${category}".`,
    suggestedCategory: null,
  };
}
