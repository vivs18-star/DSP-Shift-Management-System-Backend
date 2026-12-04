import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
} from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { QueryFailedError } from 'typeorm';
import { AuditInterceptor } from './audit-logger.interceptor';
import { getAttachedAuditLogId } from '@common/utils/http-exception-details';

describe('AuditInterceptor', () => {
  const auditLogsService = {
    log: jest.fn(),
  };

  const makeContext = (): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/api/ai-assist/client-checklist/generate',
          headers: {},
          body: { clientId: 'c1', fileId: 'f1' },
          user: { id: 'user-1', org_id: 'org-1' },
        }),
        getResponse: () => ({
          statusCode: 200,
          getHeaders: () => ({}),
        }),
      }),
    }) as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('persists the exception code and attaches the saved audit log id', async () => {
    auditLogsService.log.mockResolvedValue({ id: 'audit-99' });
    const interceptor = new AuditInterceptor(auditLogsService as never);
    const error = new BadRequestException({
      code: 'CHECKLIST_DOC_UNREADABLE',
      message: 'No extractable text from the selected document.',
    });
    const next: CallHandler = {
      handle: () => throwError(() => error),
    };

    await expect(
      lastValueFrom(interceptor.intercept(makeContext(), next)),
    ).rejects.toBe(error);

    expect(auditLogsService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        errorCode: 'CHECKLIST_DOC_UNREADABLE',
        errorMessage: 'No extractable text from the selected document.',
        requestMethod: 'POST',
        actorUserId: 'user-1',
        orgId: 'org-1',
      }),
    );
    expect(getAttachedAuditLogId(error)).toBe('audit-99');
  });

  it('stores a generic audit error message for database failures', async () => {
    auditLogsService.log.mockResolvedValue({ id: 'audit-db' });
    const interceptor = new AuditInterceptor(auditLogsService as never);
    const driverError = {
      code: '42703',
      detail: 'column patient.secret does not exist',
    };
    const error = new QueryFailedError('SELECT 1', [], driverError);
    const next: CallHandler = {
      handle: () => throwError(() => error),
    };

    await expect(
      lastValueFrom(interceptor.intercept(makeContext(), next)),
    ).rejects.toBe(error);

    expect(auditLogsService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        errorMessage: 'Database error',
      }),
    );
  });

  it('still logs successful responses without an error code', async () => {
    auditLogsService.log.mockResolvedValue({ id: 'audit-1' });
    const interceptor = new AuditInterceptor(auditLogsService as never);
    const next: CallHandler = {
      handle: () => of({ ok: true }),
    };

    await expect(
      lastValueFrom(interceptor.intercept(makeContext(), next)),
    ).resolves.toEqual({ ok: true });

    expect(auditLogsService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        errorCode: undefined,
        requestHeaders: {},
        responseBody: '{"ok":true}',
      }),
    );
  });

  it('strips authorization from stored headers and skips auth response bodies', async () => {
    auditLogsService.log.mockResolvedValue({ id: 'audit-2' });
    const interceptor = new AuditInterceptor(auditLogsService as never);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/api/auth/me/change-password',
          headers: {
            authorization: 'Bearer live-token',
            cookie: 'sid=1',
            'content-type': 'application/json',
          },
          body: { password: 'secret', email: 'a@b.com' },
          user: { id: 'user-1', org_id: 'org-1' },
        }),
        getResponse: () => ({
          statusCode: 200,
          getHeaders: () => ({ 'set-cookie': 'sid=2' }),
        }),
      }),
    } as ExecutionContext;
    const next: CallHandler = {
      handle: () => of({ token: 'new-jwt' }),
    };

    await lastValueFrom(interceptor.intercept(context, next));

    expect(auditLogsService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        requestHeaders: { 'content-type': 'application/json' },
        requestBody: JSON.stringify({ password: '***', email: 'a@b.com' }),
        responseHeaders: {},
        responseBody: undefined,
      }),
    );
  });
});
