import { HttpException, HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { getHttpExceptionMessage } from './http-exception-details';

export const GENERIC_DATABASE_CLIENT_MESSAGE = 'Database error';
export const GENERIC_INTERNAL_CLIENT_MESSAGE = 'Internal server error';

export function getRootCause(error: unknown): unknown {
  if (!error || typeof error !== 'object') return error;
  const withCause = error as { cause?: unknown };
  if (withCause.cause !== undefined && withCause.cause !== null) {
    return getRootCause(withCause.cause);
  }
  return error;
}

/** True when the error (or its cause) is TypeORM/Postgres-related. */
export function isDatabaseRelatedError(error: unknown): boolean {
  const root = getRootCause(error);
  if (root instanceof QueryFailedError) return true;
  if (!(root instanceof Error)) return false;
  return isLeakyDatabaseOrOrmMessage(root.message);
}

/** Detects messages that must not be shown to clients or in audit logs. */
export function isLeakyDatabaseOrOrmMessage(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  const lower = text.toLowerCase();

  if (lower.includes('queryfailederror')) return true;
  if (lower.includes('databasename')) return true;
  if (lower.startsWith('database error:')) return true;
  if (/relation "[^"]+" does not exist/.test(lower)) return true;
  if (/column "[^"]+" does not exist/.test(lower)) return true;
  if (lower.includes('violates foreign key constraint')) return true;
  if (lower.includes('violates not-null constraint')) return true;
  if (lower.includes('duplicate key value')) return true;
  if (/^syntax error at or near/.test(lower)) return true;

  return false;
}

function extractHttpExceptionMessageText(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  if (
    typeof response === 'object' &&
    response !== null &&
    'message' in response
  ) {
    const msg = (response as { message?: string | string[] }).message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? exception.message);
  }
  return exception.message;
}

/** Client-facing message for an HttpException (preserves intentional 4xx business text). */
export function getClientFacingHttpExceptionMessage(
  exception: HttpException,
): string {
  if (exception.getStatus() >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
    return GENERIC_INTERNAL_CLIENT_MESSAGE;
  }

  if (isDatabaseRelatedError(exception)) {
    return GENERIC_DATABASE_CLIENT_MESSAGE;
  }

  const text = extractHttpExceptionMessageText(exception);
  if (isLeakyDatabaseOrOrmMessage(text)) {
    return GENERIC_DATABASE_CLIENT_MESSAGE;
  }

  return text;
}

/** Message stored on audit log rows visible to admins. */
export function getAuditSafeErrorMessage(error: unknown): string | undefined {
  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
      return GENERIC_INTERNAL_CLIENT_MESSAGE;
    }
    if (isDatabaseRelatedError(error)) {
      return GENERIC_DATABASE_CLIENT_MESSAGE;
    }
    const text = getHttpExceptionMessage(error);
    if (text && isLeakyDatabaseOrOrmMessage(text)) {
      return GENERIC_DATABASE_CLIENT_MESSAGE;
    }
    return text;
  }

  if (isDatabaseRelatedError(error)) {
    return GENERIC_DATABASE_CLIENT_MESSAGE;
  }

  if (error instanceof Error) {
    if (isLeakyDatabaseOrOrmMessage(error.message)) {
      return GENERIC_DATABASE_CLIENT_MESSAGE;
    }
    return GENERIC_INTERNAL_CLIENT_MESSAGE;
  }

  return undefined;
}
