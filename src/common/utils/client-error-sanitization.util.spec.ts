import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import {
  getAuditSafeErrorMessage,
  getClientFacingHttpExceptionMessage,
  isLeakyDatabaseOrOrmMessage,
} from './client-error-sanitization.util';

describe('client-error-sanitization', () => {
  it('detects postgres-style leak patterns', () => {
    expect(isLeakyDatabaseOrOrmMessage('column "secret" does not exist')).toBe(
      true,
    );
    expect(
      isLeakyDatabaseOrOrmMessage(
        "Cannot read properties of undefined (reading 'databaseName')",
      ),
    ).toBe(true);
  });

  it('does not flag normal business validation text', () => {
    expect(
      isLeakyDatabaseOrOrmMessage(
        'sortColumn must be one of the following values: createdAt',
      ),
    ).toBe(false);
  });

  it('sanitizes wrapped database errors for HttpException clients', () => {
    const wrapped = new BadRequestException(
      'Database error: column patient.foo does not exist',
    );
    expect(getClientFacingHttpExceptionMessage(wrapped)).toBe('Database error');
  });

  it('genericizes 5xx HttpException messages', () => {
    const err = new InternalServerErrorException(
      'Failed to create role: column "roles"."x" does not exist',
    );
    expect(getClientFacingHttpExceptionMessage(err)).toBe(
      'Internal server error',
    );
  });

  it('preserves coded business HttpException messages for audit', () => {
    const err = new BadRequestException({
      code: 'CHECKLIST_DOC_UNREADABLE',
      message: 'No extractable text from the selected document.',
    });
    expect(getAuditSafeErrorMessage(err)).toBe(
      'No extractable text from the selected document.',
    );
  });

  it('sanitizes QueryFailedError for audit storage', () => {
    const driverError = {
      code: '42703',
      detail: 'column patient.secret does not exist',
    };
    const err = new QueryFailedError('SELECT * FROM patient', [], driverError);
    expect(getAuditSafeErrorMessage(err)).toBe('Database error');
  });
});
