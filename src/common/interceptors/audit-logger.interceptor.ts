import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { from, Observable, throwError } from 'rxjs';
import { catchError, mergeMap, tap } from 'rxjs/operators';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { getAuditSafeErrorMessage } from '@common/utils/client-error-sanitization.util';
import {
  attachAuditLogId,
  getHttpExceptionCode,
} from '@common/utils/http-exception-details';
import {
  sanitizeAuditHeaders,
  serializeAuditRequestBody,
  serializeAuditResponseBody,
} from '@common/utils/audit-log-sanitize';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest<{
      method?: string;
      originalUrl?: string;
      headers?: Record<string, unknown>;
      body?: Record<string, unknown> | null;
      user?: { id?: string; org_id?: string };
    }>();
    const response = context.switchToHttp().getResponse<{
      statusCode: number;
      getHeaders?: () => Record<string, unknown>;
    }>();

    const method = request.method ?? '';
    const originalUrl = request.originalUrl ?? '';
    const { headers, body, user } = request;
    const startTime = Date.now();

    // Skip preflight or unauthenticated or trivial requests
    if (method === 'OPTIONS' || !user || !user.id || !user.org_id) {
      return next.handle();
    }

    const segments = originalUrl.split('?')[0].split('/').filter(Boolean);
    const apiIndex = segments.indexOf('api');
    const resourceRaw =
      apiIndex !== -1 && segments.length > apiIndex + 1
        ? segments[apiIndex + 1]
        : 'unknown';

    const baseLog = {
      serviceName: 'rivergrand_api',
      operationType: `${method}_${resourceRaw.toUpperCase()}`,
      requestUrl: originalUrl,
      requestMethod: method,
      requestHeaders: sanitizeAuditHeaders(headers),
      requestBody: serializeAuditRequestBody(body),
      actorUserId: user.id,
      orgId: user.org_id,
    };

    return next.handle().pipe(
      tap({
        next: (resBody: unknown) => {
          const durationMs = Date.now() - startTime;
          const statusCode = response.statusCode;

          void this.auditLogsService.log({
            ...baseLog,
            responseStatusCode: statusCode,
            responseHeaders: sanitizeAuditHeaders(
              typeof response.getHeaders === 'function'
                ? response.getHeaders()
                : {},
            ),
            responseBody: serializeAuditResponseBody(originalUrl, resBody),
            success: statusCode >= 200 && statusCode < 400,
            errorMessage: undefined,
            errorCode: undefined,
            durationMs,
          });
        },
      }),
      catchError((err: unknown) => {
        const durationMs = Date.now() - startTime;
        const statusCode =
          err && typeof err === 'object' && 'status' in err
            ? Number((err as { status?: number }).status) || 500
            : 500;
        const errorCode = getHttpExceptionCode(err);

        return from(
          this.auditLogsService.log({
            ...baseLog,
            responseStatusCode: statusCode,
            responseHeaders: {},
            responseBody: undefined,
            success: false,
            errorMessage: getAuditSafeErrorMessage(err),
            errorCode,
            durationMs,
          }),
        ).pipe(
          mergeMap((saved) => {
            attachAuditLogId(err, saved?.id);
            return throwError(() => err);
          }),
        );
      }),
    );
  }
}
