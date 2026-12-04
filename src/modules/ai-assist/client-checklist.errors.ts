import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import {
  getHttpExceptionCode,
  getHttpExceptionMessage,
} from '@common/utils/http-exception-details';

export const CHECKLIST_ERROR_CODES = {
  CLIENT_NOT_FOUND: 'CHECKLIST_CLIENT_NOT_FOUND',
  DOC_NOT_FOUND: 'CHECKLIST_DOC_NOT_FOUND',
  DOC_EXPIRED: 'CHECKLIST_DOC_EXPIRED',
  DOC_UNREADABLE: 'CHECKLIST_DOC_UNREADABLE',
  GENERATE_TIMEOUT: 'CHECKLIST_GENERATE_TIMEOUT',
  LLM_INVALID: 'CHECKLIST_LLM_INVALID',
  LLM_ERROR: 'CHECKLIST_LLM_ERROR',
  AI_REJECTED: 'CHECKLIST_AI_REJECTED',
  AI_AUTH_FAILED: 'CHECKLIST_AI_AUTH_FAILED',
  AI_UNAVAILABLE: 'CHECKLIST_AI_UNAVAILABLE',
} as const;

export type ChecklistErrorCode =
  (typeof CHECKLIST_ERROR_CODES)[keyof typeof CHECKLIST_ERROR_CODES];

export function checklistNotFound(
  code: ChecklistErrorCode,
  message: string,
): NotFoundException {
  return new NotFoundException({ code, message });
}

export function checklistBadRequest(
  code: ChecklistErrorCode,
  message: string,
): BadRequestException {
  return new BadRequestException({ code, message });
}

function mapBadGatewayCode(message: string): ChecklistErrorCode {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid response')) {
    return CHECKLIST_ERROR_CODES.LLM_INVALID;
  }
  if (normalized.includes('llm service error')) {
    return CHECKLIST_ERROR_CODES.LLM_ERROR;
  }
  if (normalized.includes('authentication')) {
    return CHECKLIST_ERROR_CODES.AI_AUTH_FAILED;
  }
  return CHECKLIST_ERROR_CODES.AI_UNAVAILABLE;
}

export function toChecklistAiException(error: unknown): never {
  if (error instanceof HttpException) {
    const existing = getHttpExceptionCode(error);
    if (existing?.startsWith('CHECKLIST_')) {
      throw error;
    }

    const message = getHttpExceptionMessage(error);

    if (error instanceof GatewayTimeoutException) {
      throw new GatewayTimeoutException({
        code: CHECKLIST_ERROR_CODES.GENERATE_TIMEOUT,
        message: message || 'AI service request timed out',
      });
    }

    if (error instanceof BadGatewayException) {
      const fallback = message || 'AI service unavailable';
      throw new BadGatewayException({
        code: mapBadGatewayCode(fallback),
        message: fallback,
      });
    }

    if (error instanceof BadRequestException) {
      throw new BadRequestException({
        code: CHECKLIST_ERROR_CODES.AI_REJECTED,
        message: message || 'AI service rejected the request',
      });
    }
  }

  throw error;
}
