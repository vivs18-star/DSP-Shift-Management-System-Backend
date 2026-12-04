import { AiValidationStatus } from '../entities/visit.entity';

export class AiValidationSubmitResponseDto {
  status: AiValidationStatus;
  missingCarePlans: string[];
  summary: string | null;
  canForceSubmit: boolean;
  errorType: 'timeout' | 'unavailable' | 'http' | null;
}
