import { HttpException } from '@nestjs/common';

export function getHttpExceptionCode(error: unknown): string | undefined {
  if (!(error instanceof HttpException)) return undefined;
  const response = error.getResponse();
  if (typeof response !== 'object' || response === null) return undefined;
  const code = (response as { code?: unknown }).code;
  return typeof code === 'string' && code.trim() ? code.trim() : undefined;
}

export function getHttpExceptionMessage(error: unknown): string | undefined {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'string' && response.trim()) {
      return response.trim();
    }
    if (typeof response === 'object' && response !== null) {
      const message = (response as { message?: string | string[] }).message;
      if (Array.isArray(message) && message[0]) {
        return String(message[0]);
      }
      if (typeof message === 'string' && message.trim()) {
        return message.trim();
      }
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return undefined;
}

export function getAttachedAuditLogId(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const attached = (error as { auditLogId?: unknown }).auditLogId;
  if (typeof attached === 'string' && attached.trim()) {
    return attached.trim();
  }
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null) {
      const fromBody = (response as { auditLogId?: unknown }).auditLogId;
      if (typeof fromBody === 'string' && fromBody.trim()) {
        return fromBody.trim();
      }
    }
  }
  return undefined;
}

export function attachAuditLogId(error: unknown, auditLogId?: string): void {
  if (!auditLogId || !error || typeof error !== 'object') return;
  (error as { auditLogId?: string }).auditLogId = auditLogId;
  if (!(error instanceof HttpException)) return;
  const response = error.getResponse();
  if (typeof response === 'object' && response !== null) {
    (response as { auditLogId?: string }).auditLogId = auditLogId;
  }
}
