import {
  MedicalProfessionalType,
  ShiftMedicalProfessionalVisit,
} from './entities/shift-medical-professional-visit.entity';

const TYPE_LABELS: Record<MedicalProfessionalType, string> = {
  [MedicalProfessionalType.MEDICAL_PROFESSIONAL]: 'medical professional',
  [MedicalProfessionalType.CONSULTANT]: 'consultant',
  [MedicalProfessionalType.THERAPIST]: 'therapist',
  [MedicalProfessionalType.OTHER]: 'other',
};

function resolveTypeLabel(
  professionalType: MedicalProfessionalType,
  otherProfessionalType: string | null | undefined,
): string {
  if (professionalType === MedicalProfessionalType.OTHER) {
    const other = (otherProfessionalType ?? '').trim();
    return other || TYPE_LABELS[MedicalProfessionalType.OTHER];
  }
  return TYPE_LABELS[professionalType] ?? 'medical professional';
}

function formatTimeLabel(visitedAt: Date): string {
  const hours = visitedAt.getHours();
  const minutes = visitedAt.getMinutes();
  const period = hours >= 12 ? 'pm' : 'am';
  const hour12 = hours % 12 || 12;
  const minutePart = minutes.toString().padStart(2, '0');
  return `${hour12}:${minutePart}${period}`;
}

function formatDayLabel(visitedAt: Date, now = new Date()): string {
  const visitDay = new Date(
    visitedAt.getFullYear(),
    visitedAt.getMonth(),
    visitedAt.getDate(),
  );
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (today.getTime() - visitDay.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  return visitedAt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatMedicalProfessionalVisitSummary(
  row: Pick<
    ShiftMedicalProfessionalVisit,
    'professionalType' | 'otherProfessionalType' | 'visitedAt' | 'reason'
  >,
  now = new Date(),
): string {
  const typeLabel = resolveTypeLabel(
    row.professionalType,
    row.otherProfessionalType,
  );
  const dayLabel = formatDayLabel(new Date(row.visitedAt), now);
  const timeLabel = formatTimeLabel(new Date(row.visitedAt));
  const reason = (row.reason ?? '').trim();
  const reasonPart = reason ? ` for ${reason}` : '';
  return `Visited ${typeLabel} ${dayLabel} at ${timeLabel}${reasonPart}.`;
}

export function mergeMedicalVisitSummariesIntoNotes(
  notes: string,
  summaries: string[],
): string {
  const base = (notes ?? '').trim();
  const missing = summaries
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !base.includes(line));
  if (!missing.length) return base;
  if (!base) return missing.join('\n');
  return `${base}\n\n${missing.join('\n')}`;
}
