import { BadRequestException } from '@nestjs/common';
import { FileRelatedEntityType } from './file-related-entity.enum';

/** Client, DSP, coordinator, then system — then the remaining related-record types. */
export const FILE_BUCKET_TYPE_ORDER: readonly FileRelatedEntityType[] = [
  FileRelatedEntityType.PATIENT,
  FileRelatedEntityType.DSP,
  FileRelatedEntityType.CARE_COORDINATOR,
  FileRelatedEntityType.SYSTEM,
  FileRelatedEntityType.TRAINING_CONTENT,
  FileRelatedEntityType.SHIFT,
  FileRelatedEntityType.USER,
  FileRelatedEntityType.FORM_SUBMISSION,
];

export type FileTypeBucket = {
  relatedEntityType: string;
  fileCount: number;
  recordCount: number;
};

export type FileRecordBucketMatch = 'name' | 'file' | 'both';

export type FileRecordBucket = {
  relatedEntityType: string;
  relatedEntityId: string;
  /** Set for SYSTEM buckets (empty string = organization / unnamed). Null otherwise. */
  systemRecordName: string | null;
  displayName: string;
  roleLabel: string;
  fileCount: number;
  lastUpdatedAt: Date | null;
  matchedBy: FileRecordBucketMatch;
};

export function parseFileRelatedEntityType(
  value?: string | null,
): FileRelatedEntityType | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.toUpperCase();
  const values: string[] = Object.values(FileRelatedEntityType);
  if (!values.includes(normalized)) {
    throw new BadRequestException('Invalid relatedEntityType');
  }
  return normalized as FileRelatedEntityType;
}

export function sortTypeBuckets(rows: FileTypeBucket[]): FileTypeBucket[] {
  const rank = new Map(
    FILE_BUCKET_TYPE_ORDER.map((type, index) => [type as string, index]),
  );
  return [...rows].sort((a, b) => {
    const ar = rank.get(a.relatedEntityType) ?? 1000;
    const br = rank.get(b.relatedEntityType) ?? 1000;
    if (ar !== br) return ar - br;
    return a.relatedEntityType.localeCompare(b.relatedEntityType);
  });
}

/**
 * Group key for SYSTEM rows: first tag (the system record name).
 * Other types collapse to '' so they group only by related entity id.
 * Query alias must be `f`.
 */
export function systemRecordKeySql(alias = 'f'): string {
  return `CASE WHEN ${alias}.related_entity_type = '${FileRelatedEntityType.SYSTEM}' THEN COALESCE(NULLIF(BTRIM(${alias}.tags[1]), ''), '') ELSE '' END`;
}

/** Resolved record title. Joins: p, du, uu, cc, v, sp, tc. Alias must be `f`. */
export function recordDisplayNameSql(): string {
  const system = FileRelatedEntityType.SYSTEM;
  const patient = FileRelatedEntityType.PATIENT;
  const dsp = FileRelatedEntityType.DSP;
  const user = FileRelatedEntityType.USER;
  const cc = FileRelatedEntityType.CARE_COORDINATOR;
  const shift = FileRelatedEntityType.SHIFT;
  const training = FileRelatedEntityType.TRAINING_CONTENT;
  const form = FileRelatedEntityType.FORM_SUBMISSION;
  return `CASE f.related_entity_type
    WHEN '${patient}' THEN NULLIF(BTRIM(CONCAT(COALESCE(p.first_name, ''), ' ', COALESCE(p.last_name, ''))), '')
    WHEN '${dsp}' THEN NULLIF(BTRIM(CONCAT(COALESCE(du.first_name, ''), ' ', COALESCE(du.last_name, ''))), '')
    WHEN '${user}' THEN NULLIF(BTRIM(CONCAT(COALESCE(uu.first_name, ''), ' ', COALESCE(uu.last_name, ''))), '')
    WHEN '${cc}' THEN NULLIF(BTRIM(CONCAT(COALESCE(cc.first_name, ''), ' ', COALESCE(cc.last_name, ''))), '')
    WHEN '${system}' THEN NULLIF(BTRIM(f.tags[1]), '')
    WHEN '${shift}' THEN NULLIF(BTRIM(CONCAT(
      COALESCE(sp.first_name, ''), ' ', COALESCE(sp.last_name, ''),
      CASE WHEN v.started_at IS NULL THEN '' ELSE CONCAT(' · ', TO_CHAR(v.started_at, 'YYYY-MM-DD')) END
    )), '')
    WHEN '${training}' THEN NULLIF(BTRIM(tc.title), '')
    WHEN '${form}' THEN 'Form submission'
    ELSE NULL
  END`;
}

export function recordDisplayFallbackSql(): string {
  const system = FileRelatedEntityType.SYSTEM;
  const shift = FileRelatedEntityType.SHIFT;
  const training = FileRelatedEntityType.TRAINING_CONTENT;
  const form = FileRelatedEntityType.FORM_SUBMISSION;
  return `CASE f.related_entity_type
    WHEN '${system}' THEN 'Organization'
    WHEN '${shift}' THEN 'Shift'
    WHEN '${training}' THEN 'Training Hub'
    WHEN '${form}' THEN 'Form submission'
    ELSE '—'
  END`;
}

export function recordRoleLabelSql(): string {
  return `CASE f.related_entity_type
    WHEN '${FileRelatedEntityType.PATIENT}' THEN 'Client'
    WHEN '${FileRelatedEntityType.DSP}' THEN 'DSP'
    WHEN '${FileRelatedEntityType.CARE_COORDINATOR}' THEN 'Care Coordinator'
    WHEN '${FileRelatedEntityType.SYSTEM}' THEN 'System'
    WHEN '${FileRelatedEntityType.SHIFT}' THEN 'Shift'
    WHEN '${FileRelatedEntityType.TRAINING_CONTENT}' THEN 'Training'
    WHEN '${FileRelatedEntityType.USER}' THEN 'User'
    WHEN '${FileRelatedEntityType.FORM_SUBMISSION}' THEN 'Form'
    ELSE '—'
  END`;
}
