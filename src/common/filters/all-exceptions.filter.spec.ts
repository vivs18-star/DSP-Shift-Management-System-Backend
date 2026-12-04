import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  InternalServerErrorException,
} from '@nestjs/common';
import { AUTH_RATE_LIMIT_MESSAGE } from '@common/constants';
import { QueryFailedError } from 'typeorm';
import { AllExceptionFilter } from './all-exceptions.filter';
import { attachAuditLogId } from '@common/utils/http-exception-details';

describe('AllExceptionFilter', () => {
  it('forwards code and auditLogId so the client can open the log', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({
          method: 'POST',
          url: '/ai-assist/client-checklist/generate',
        }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);
    const exception = new BadRequestException({
      code: 'CHECKLIST_DOC_UNREADABLE',
      message: 'No extractable text from the selected document.',
    });
    attachAuditLogId(exception, 'audit-42');

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'No extractable text from the selected document.',
        code: 'CHECKLIST_DOC_UNREADABLE',
        auditLogId: 'audit-42',
      }),
    );
  });

  it('returns a generic message for QueryFailedError without Postgres detail', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'GET', url: '/patient' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);
    const driverError = {
      code: '42703',
      detail: 'column patient.secret does not exist',
    };
    const exception = new QueryFailedError('SELECT', [], driverError);

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'Database error',
      }),
    );
    expect(json.mock.calls[0][0].detail).toBeUndefined();
  });

  it('sanitizes wrapped database errors in HttpException responses', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'GET', url: '/user' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);
    const exception = new BadRequestException(
      'Database error: column users.secret does not exist',
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'Database error',
      }),
    );
  });

  it('genericizes 5xx HttpException messages', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'POST', url: '/roles' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);

    filter.catch(
      new InternalServerErrorException('Failed: SELECT * FROM roles'),
      host,
    );

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'Internal server error',
      }),
    );
  });

  it('maps ThrottlerException to the auth rate-limit message', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'POST', url: '/auth/login' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);
    const exception = new HttpException(
      'ThrottlerException: Too Many Requests',
      429,
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: AUTH_RATE_LIMIT_MESSAGE,
      }),
    );
  });

  it('returns a generic message for unhandled 5xx errors', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'GET', url: '/visit' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);

    filter.catch(new Error('secret stack trace detail'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'Internal server error',
      }),
    );
  });

  it('MED-SEC-05: gives 5xx and database errors a correlation id that is also logged', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'GET', url: '/patient?sortColumn=x' }),
      }),
    } as ArgumentsHost;
    const logger = { warn: jest.fn(), error: jest.fn() };
    const filter = new AllExceptionFilter(logger as never);

    const driverError = {
      code: '22P02',
      detail: 'Key (ssn)=(123-45-6789) leaked',
    };
    filter.catch(new QueryFailedError('SELECT', [], driverError), host);

    const body = json.mock.calls[0][0] as Record<string, unknown>;
    expect(typeof body.correlationId).toBe('string');
    expect(JSON.stringify(body)).not.toContain('123-45-6789');
    expect(logger.error).toHaveBeenCalledWith(
      'Database exception',
      expect.objectContaining({
        correlationId: body.correlationId,
        detail: 'Key (ssn)=(123-45-6789) leaked',
      }),
    );
  });

  it('does not add a correlation id to ordinary 4xx responses', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'POST', url: '/visit' }),
      }),
    } as ArgumentsHost;
    const filter = new AllExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as never);

    filter.catch(new BadRequestException('clientId is required'), host);

    expect(json.mock.calls[0][0].correlationId).toBeUndefined();
  });
});
