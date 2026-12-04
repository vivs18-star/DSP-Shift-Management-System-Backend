import { AiValidationStatus } from './entities/visit.entity';
import {
  buildAiValidateSubmitDraftUpdate,
  buildAiValidationSubmitResult,
  canFinalizeShiftWithAiValidation,
} from './visit-ai-validation.util';

describe('visit-ai-validation.util', () => {
  describe('buildAiValidationSubmitResult', () => {
    it('marks missing care plans as FAILED and allows force submit', () => {
      const result = buildAiValidationSubmitResult({
        validationResponse: {
          care_plan_coverage: {
            Hygiene: true,
            Nutrition: false,
          },
        },
      });

      expect(result.status).toBe(AiValidationStatus.FAILED);
      expect(result.missingCarePlans).toEqual(['Nutrition']);
      expect(result.canForceSubmit).toBe(true);
    });

    it('returns ERROR with force submit when AI is unavailable', () => {
      const result = buildAiValidationSubmitResult({
        validationResponse: null,
        errorType: 'timeout',
      });

      expect(result.status).toBe(AiValidationStatus.ERROR);
      expect(result.canForceSubmit).toBe(true);
      expect(result.errorType).toBe('timeout');
    });

    it('returns PASSED when all care plans are covered', () => {
      const result = buildAiValidationSubmitResult({
        validationResponse: {
          care_plan_coverage: {
            Hygiene: true,
            Nutrition: true,
          },
        },
      });

      expect(result.status).toBe(AiValidationStatus.PASSED);
      expect(result.missingCarePlans).toEqual([]);
      expect(result.canForceSubmit).toBe(false);
    });
  });

  describe('buildAiValidateSubmitDraftUpdate', () => {
    it('returns null when no draft fields are provided', () => {
      expect(buildAiValidateSubmitDraftUpdate()).toBeNull();
      expect(buildAiValidateSubmitDraftUpdate({})).toBeNull();
    });

    it('keeps only notes, attestation, and attestation name', () => {
      expect(
        buildAiValidateSubmitDraftUpdate({
          notes: 'Took medicine at 3',
          attestation: true,
          attestationName: 'Jane DSP',
        }),
      ).toEqual({
        notes: 'Took medicine at 3',
        attestation: true,
        attestationName: 'Jane DSP',
      });
    });
  });

  describe('canFinalizeShiftWithAiValidation', () => {
    it('allows submit when shift has no care plan items', () => {
      expect(
        canFinalizeShiftWithAiValidation({
          forceSubmit: false,
          aiValidationStatus: null,
          aiValidatedAt: null,
          requiresAiValidation: false,
        }).allowed,
      ).toBe(true);
    });

    it('requires PASSED status for normal submit', () => {
      expect(
        canFinalizeShiftWithAiValidation({
          forceSubmit: false,
          aiValidationStatus: AiValidationStatus.FAILED,
          aiValidatedAt: new Date(),
        }).allowed,
      ).toBe(false);
    });

    it('allows force submit after validation attempt', () => {
      expect(
        canFinalizeShiftWithAiValidation({
          forceSubmit: true,
          aiValidationStatus: AiValidationStatus.FAILED,
          aiValidatedAt: new Date(),
        }).allowed,
      ).toBe(true);
    });

    it('blocks force submit without prior validation attempt', () => {
      expect(
        canFinalizeShiftWithAiValidation({
          forceSubmit: true,
          aiValidationStatus: null,
          aiValidatedAt: null,
        }).allowed,
      ).toBe(false);
    });
  });
});
