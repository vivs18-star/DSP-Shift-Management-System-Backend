import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { randomUUID } from 'crypto';
import { QueryFailedError } from 'typeorm';
import { Request, Response } from 'express';
import { AUTH_RATE_LIMIT_MESSAGE } from '@common/constants';
import { AppLogger } from '@common/logger/app.logger';
import { PostgresDriverError } from '@common/interface/error.interface';
import { getAttachedAuditLogId } from '@common/utils/http-exception-details';
import {
  GENERIC_DATABASE_CLIENT_MESSAGE,
  GENERIC_INTERNAL_CLIENT_MESSAGE,
  getClientFacingHttpExceptionMessage,
} from '@common/utils/client-error-sanitization.util';

/** Keys the response envelope already owns, so they are never copied from the exception body. */
const RESERVED_ERROR_KEYS = new Set([
  'message',
  'statusCode',
  'error',
  'success',
  'timestamp',
]);

@Catch()
export class AllExceptionFilter implements ExceptionFilter<unknown> {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();

    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status = this.getStatus(exception);
    const message = this.getMessage(exception);
    const details = this.getErrorDetails(exception);
    const auditLogId = getAttachedAuditLogId(exception);
    // MED-SEC-05: server errors and database errors return only a generic
    // message plus this id; the detail is logged server-side under the same id.
    const correlationId =
      (status as number) >= 500 || exception instanceof QueryFailedError
        ? randomUUID()
        : undefined;

    // ✅ LOG FULL ERROR (server-side)
    this.logException(exception, request, status, correlationId);
    this.reportToSentry(exception, request, status);

    response.status(status).json({
      success: false,
      message,
      ...details,
      ...(auditLogId ? { auditLogId } : {}),
      ...(correlationId ? { correlationId } : {}),
      // path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * An HttpException thrown with a `code` carries machine-readable fields the
   * client needs to branch on (e.g. a blackout rejection also sends the
   * blackout id), so those are forwarded instead of collapsed into the message.
   */
  private getErrorDetails(error: unknown): Record<string, unknown> {
    if (!(error instanceof HttpException)) return {};

    const response = error.getResponse();
    if (typeof response !== 'object' || response === null) return {};

    const body = response as Record<string, unknown>;
    if (typeof body.code !== 'string') return {};

    return Object.fromEntries(
      Object.entries(body).filter(([key]) => !RESERVED_ERROR_KEYS.has(key)),
    );
  }

  private getStatus(error: unknown): HttpStatus {
    if (error instanceof HttpException) {
      return error.getStatus();
    }

    if (error instanceof QueryFailedError) {
      return HttpStatus.BAD_REQUEST;
    }

    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private getMessage(error: unknown): string {
    // ---------- TYPEORM ----------
    if (error instanceof QueryFailedError) {
      return GENERIC_DATABASE_CLIENT_MESSAGE;
    }

    // ---------- HTTP ----------
    if (error instanceof HttpException) {
      return this.normalizeClientErrorMessage(
        getClientFacingHttpExceptionMessage(error),
        error,
      );
    }

    // ---------- GENERIC ----------
    if (error instanceof Error) {
      return this.normalizeClientErrorMessage(
        GENERIC_INTERNAL_CLIENT_MESSAGE,
        error,
      );
    }

    return GENERIC_INTERNAL_CLIENT_MESSAGE;
  }

  /** Preserve friendly auth rate-limit copy from ThrottlerException. */
  private normalizeClientErrorMessage(message: string, error?: Error): string {
    const candidates = [message, error?.message].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    if (candidates.some((value) => /throttlerexception/i.test(value))) {
      return AUTH_RATE_LIMIT_MESSAGE;
    }
    return message;
  }

  private logException(
    exception: unknown,
    request: Request,
    status: HttpStatus,
    correlationId?: string,
  ): void {
    if (exception instanceof QueryFailedError) {
      const driverError = exception.driverError as PostgresDriverError;

      this.logger.error('Database exception', {
        correlationId,
        status,
        method: request.method,
        path: request.url,
        code: driverError?.code,
        detail: driverError?.detail,
      });
      return;
    }

    if (exception instanceof HttpException) {
      this.logger.warn('HTTP exception', {
        ...(correlationId ? { correlationId } : {}),
        status,
        method: request.method,
        path: request.url,
        message: exception.message,
      });
      return;
    }

    if (exception instanceof Error) {
      this.logger.error(
        correlationId
          ? `Unhandled exception (correlationId=${correlationId})`
          : 'Unhandled exception',
        exception,
      );
      return;
    }

    this.logger.error('Unknown exception type', {
      correlationId,
      exception,
      status,
      path: request.url,
    });
  }

  private reportToSentry(
    exception: unknown,
    request: Request,
    status: HttpStatus,
  ): void {
    if (!process.env.SENTRY_DSN) return;

    if (exception instanceof QueryFailedError) {
      const driverError = exception.driverError as PostgresDriverError;
      Sentry.withScope((scope) => {
        scope.setTag('error.type', 'database');
        scope.setTag('db.code', driverError?.code ?? 'unknown');
        scope.setTag('http.status', String(status));
        scope.setContext('request', {
          method: request.method,
          path: request.url,
        });
        Sentry.captureException(exception);
      });
      return;
    }

    const statusCode = status as number;
    if (statusCode >= 400 && statusCode < 500) return;

    if (exception instanceof HttpException) {
      Sentry.withScope((scope) => {
        scope.setTag('error.type', 'http');
        scope.setTag('http.status', String(status));
        scope.setContext('request', {
          method: request.method,
          path: request.url,
        });
        Sentry.captureException(exception);
      });
      return;
    }

    Sentry.withScope((scope) => {
      scope.setTag('error.type', 'unhandled');
      scope.setTag('http.status', String(status));
      scope.setContext('request', {
        method: request.method,
        path: request.url,
      });
      Sentry.captureException(
        exception instanceof Error ? exception : new Error(String(exception)),
      );
    });
  }
}
