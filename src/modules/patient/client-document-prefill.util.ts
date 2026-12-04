/**
 * Pure helpers for "Create new client via document": the prompt sent to the
 * model and the normalization of its answer into a client prefill payload.
 * Nothing here persists data or logs document content.
 */

export type ClientPrefillFieldKey =
  | 'firstName'
  | 'lastName'
  | 'phone'
  | 'address'
  | 'buildingNumber'
  | 'apartmentNumber'
  | 'county'
  | 'school'
  | 'primaryContactName'
  | 'primaryContactPhone'
  | 'monthlyHoursAllocation'
  | 'notes';

export interface ClientPrefillFieldSpec {
  key: ClientPrefillFieldKey;
  type: 'string' | 'phone' | 'number';
  description: string;
  maxLength?: number;
}

/** Mirrors the client (patient) fields accepted by CreatePatientDto. */
export const CLIENT_PREFILL_FIELDS: readonly ClientPrefillFieldSpec[] = [
  { key: 'firstName', type: 'string', description: "Client's first name" },
  { key: 'lastName', type: 'string', description: "Client's last name" },
  {
    key: 'phone',
    type: 'phone',
    description: "Client's own phone number",
    maxLength: 50,
  },
  {
    key: 'address',
    type: 'string',
    description:
      "Client's residential street address including city, state and ZIP",
  },
  {
    key: 'buildingNumber',
    type: 'string',
    description: 'Building number of the residence, if separate',
    maxLength: 50,
  },
  {
    key: 'apartmentNumber',
    type: 'string',
    description: 'Apartment / unit number of the residence',
    maxLength: 50,
  },
  {
    key: 'county',
    type: 'string',
    description: 'County of residence',
    maxLength: 100,
  },
  {
    key: 'school',
    type: 'string',
    description: 'School the client attends, if any',
    maxLength: 150,
  },
  {
    key: 'primaryContactName',
    type: 'string',
    description:
      'Primary contact / guardian / representative name (not the client)',
    maxLength: 120,
  },
  {
    key: 'primaryContactPhone',
    type: 'phone',
    description: 'Phone number of the primary contact / guardian',
    maxLength: 50,
  },
  {
    key: 'monthlyHoursAllocation',
    type: 'number',
    description: 'Authorized service hours per month, as a number',
  },
  {
    key: 'notes',
    type: 'string',
    description:
      'Short (max 3 sentences) summary of support needs relevant to staff',
    maxLength: 2000,
  },
];

export interface ClientPrefillField {
  value: string | number | null;
  found: boolean;
  /** 0..1; 0 when not found. */
  confidence: number;
}

export type ClientPrefillFields = Record<
  ClientPrefillFieldKey,
  ClientPrefillField
>;

export interface ClientPrefillResult {
  fields: ClientPrefillFields;
  missingFields: ClientPrefillFieldKey[];
}

const DEFAULT_FOUND_CONFIDENCE = 0.5;
const NOT_FOUND_TOKENS = new Set([
  '',
  'n/a',
  'na',
  'none',
  'null',
  'unknown',
  'not found',
  'not available',
  'not provided',
  'not specified',
  '-',
]);

export function buildClientPrefillSystemPrompt(): string {
  const fieldLines = CLIENT_PREFILL_FIELDS.map(
    (field) => `- ${field.key} (${field.type}): ${field.description}`,
  ).join('\n');

  return [
    'You extract client intake details from a care document such as an Individual Support Plan (ISP).',
    'Only report information that is explicitly stated in the document. Never guess or invent values.',
    'Return ONLY a JSON object with this exact shape and no other text:',
    '{"fields": {"<fieldKey>": {"value": <string|number|null>, "confidence": <number 0..1>}}}',
    'Use null as the value when the document does not contain the information.',
    'Fields:',
    fieldLines,
  ].join('\n');
}

/** Pulls the first JSON object out of a model reply (tolerates code fences). */
export function parseModelJson(
  content: string,
): Record<string, unknown> | null {
  if (typeof content !== 'string') return null;
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  const candidates = [trimmed];
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

/**
 * Formats a phone the way CreatePatientDto expects (`+1 123-456-7890`).
 * Returns null when the digits do not form a recognizable number.
 */
export function normalizePhone(raw: string): string | null {
  const hasPlus = raw.trim().startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+1 ${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 ${digits.slice(1, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (hasPlus && digits.length > 10 && digits.length <= 13) {
    const cc = digits.slice(0, digits.length - 10);
    const rest = digits.slice(-10);
    return `+${cc} ${rest.slice(0, 3)}-${rest.slice(3, 6)}-${rest.slice(6)}`;
  }
  return null;
}

function clampConfidence(raw: unknown): number {
  const num = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof num !== 'number' || !Number.isFinite(num)) {
    return DEFAULT_FOUND_CONFIDENCE;
  }
  // Accept 0..100 percentages as well as 0..1.
  const scaled = num > 1 && num <= 100 ? num / 100 : num;
  return Math.round(Math.min(1, Math.max(0, scaled)) * 100) / 100;
}

function readRawField(
  source: Record<string, unknown>,
  key: string,
): { value: unknown; confidence: unknown } {
  const entry = source[key];
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const obj = entry as Record<string, unknown>;
    return { value: obj.value, confidence: obj.confidence };
  }
  return { value: entry, confidence: undefined };
}

function notFound(): ClientPrefillField {
  return { value: null, found: false, confidence: 0 };
}

function normalizeField(
  spec: ClientPrefillFieldSpec,
  rawValue: unknown,
  rawConfidence: unknown,
): ClientPrefillField {
  if (rawValue === null || rawValue === undefined) return notFound();

  if (spec.type === 'number') {
    const num =
      typeof rawValue === 'number'
        ? rawValue
        : typeof rawValue === 'string'
          ? Number(rawValue.replace(/[^0-9.]/g, ''))
          : NaN;
    if (
      !Number.isFinite(num) ||
      num < 0 ||
      (typeof rawValue === 'string' && !/\d/.test(rawValue))
    ) {
      return notFound();
    }
    return {
      value: num,
      found: true,
      confidence: clampConfidence(rawConfidence),
    };
  }

  if (typeof rawValue !== 'string' && typeof rawValue !== 'number') {
    return notFound();
  }
  let value = String(rawValue).replace(/\s+/g, ' ').trim();
  if (NOT_FOUND_TOKENS.has(value.toLowerCase())) return notFound();

  let confidence = clampConfidence(rawConfidence);
  if (spec.type === 'phone') {
    const phone = normalizePhone(value);
    if (phone) {
      value = phone;
    } else {
      // Keep what the document says so the admin can fix it, but flag it.
      confidence = Math.min(confidence, 0.3);
    }
  }
  if (spec.maxLength && value.length > spec.maxLength) {
    value = value.slice(0, spec.maxLength).trim();
  }
  if (!value) return notFound();
  return { value, found: true, confidence };
}

/** Maps a model reply onto every client prefill field with found flags. */
export function normalizeClientPrefill(
  raw: Record<string, unknown> | null | undefined,
): ClientPrefillResult {
  const nested = raw?.fields;
  const fieldsSource =
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? (nested as Record<string, unknown>)
      : (raw ?? {});

  const fields = {} as ClientPrefillFields;
  const missingFields: ClientPrefillFieldKey[] = [];
  for (const spec of CLIENT_PREFILL_FIELDS) {
    const { value, confidence } = readRawField(fieldsSource, spec.key);
    const field = normalizeField(spec, value, confidence);
    fields[spec.key] = field;
    if (!field.found) missingFields.push(spec.key);
  }
  return { fields, missingFields };
}
