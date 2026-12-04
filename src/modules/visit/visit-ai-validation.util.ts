import {
  extractCarePlanCoverage,
  getMissingCarePlansFromCoverage,
} from '@modules/shift-care-plan/care-plan-align.util';
import { AiValidationStatus } from './entities/visit.entity';

export type AiValidationErrorType = 'timeout' | 'unavailable' | 'http' | null;

export type AiValidationSubmitResult = {
  status: AiValidationStatus;
  missingCarePlans: string[];
  canForceSubmit: boolean;
  errorType: AiValidationErrorType;
};

export function buildAiValidationSubmitResult(params: {
  validationResponse: unknown;
  errorType?: AiValidationErrorType;
}): AiValidationSubmitResult {
  const errorType = params.errorType ?? null;

  if (errorType) {
    return {
      status: AiValidationStatus.ERROR,
      missingCarePlans: [],
      canForceSubmit: true,
      errorType,
    };
  }

  const coverage = extractCarePlanCoverage(params.validationResponse);
  const missingCarePlans = getMissingCarePlansFromCoverage(coverage);

  if (missingCarePlans.length > 0) {
    return {
      status: AiValidationStatus.FAILED,
      missingCarePlans,
      canForceSubmit: true,
      errorType: null,
    };
  }

  return {
    status: AiValidationStatus.PASSED,
    missingCarePlans: [],
    canForceSubmit: false,
    errorType: null,
  };
}

export type AiValidateSubmitDraft = {
  notes?: string;
  attestation?: boolean;
  attestationName?: string;
};

export type AiValidateSubmitDraftUpdate = {
  notes?: string;
  attestation?: boolean;
  attestationName?: string;
};

export function buildAiValidateSubmitDraftUpdate(
  draft?: AiValidateSubmitDraft | null,
): AiValidateSubmitDraftUpdate | null {
  if (!draft) {
    return null;
  }

  const update: AiValidateSubmitDraftUpdate = {};
  if (typeof draft.notes === 'string') {
    update.notes = draft.notes;
  }
  if (typeof draft.attestation === 'boolean') {
    update.attestation = draft.attestation;
  }
  if (typeof draft.attestationName === 'string') {
    update.attestationName = draft.attestationName;
  }

  return Object.keys(update).length > 0 ? update : null;
}

export function canFinalizeShiftWithAiValidation(params: {
  forceSubmit: boolean;
  aiValidationStatus: AiValidationStatus | null;
  aiValidatedAt: Date | null;
  requiresAiValidation?: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.requiresAiValidation === false) {
    return { allowed: true };
  }

  if (params.forceSubmit) {
    if (!params.aiValidatedAt) {
      return {
        allowed: false,
        reason:
          'AI validation must be attempted before force submitting this shift.',
      };
    }
    return { allowed: true };
  }

  if (params.aiValidationStatus !== AiValidationStatus.PASSED) {
    return {
      allowed: false,
      reason: 'Complete AI validation before submitting this shift.',
    };
  }

  return { allowed: true };
}
