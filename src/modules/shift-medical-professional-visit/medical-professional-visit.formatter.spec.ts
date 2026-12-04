import { MedicalProfessionalType } from './entities/shift-medical-professional-visit.entity';
import {
  formatMedicalProfessionalVisitSummary,
  mergeMedicalVisitSummariesIntoNotes,
} from './medical-professional-visit.formatter';

describe('medical-professional-visit.formatter', () => {
  it('formats a therapist visit for today', () => {
    const now = new Date();
    const visitedAt = new Date(now);
    visitedAt.setHours(15, 15, 0, 0);
    const line = formatMedicalProfessionalVisitSummary(
      {
        professionalType: MedicalProfessionalType.THERAPIST,
        otherProfessionalType: null,
        visitedAt,
        reason: 'medication review',
      },
      now,
    );

    expect(line).toContain('Visited therapist');
    expect(line).toContain('today');
    expect(line).toContain('at 3:15pm');
    expect(line).toContain('for medication review.');
  });

  it('uses other professional type freeform text', () => {
    const line = formatMedicalProfessionalVisitSummary({
      professionalType: MedicalProfessionalType.OTHER,
      otherProfessionalType: 'Nutritionist',
      visitedAt: new Date('2026-10-14T10:00:00.000Z'),
      reason: 'diet plan',
    });

    expect(line).toContain('Visited Nutritionist');
    expect(line).toContain('for diet plan.');
  });

  it('merges missing medical visit lines into notes without duplicates', () => {
    const existing = 'Visited therapist today at 3:15pm for therapy.';
    const merged = mergeMedicalVisitSummariesIntoNotes(existing, [
      'Visited therapist today at 3:15pm for therapy.',
      'Visited consultant today at 4:00pm for follow-up.',
    ]);

    expect(merged).toBe(
      'Visited therapist today at 3:15pm for therapy.\n\nVisited consultant today at 4:00pm for follow-up.',
    );
  });
});
