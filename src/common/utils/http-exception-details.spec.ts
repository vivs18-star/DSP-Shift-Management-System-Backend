import { BadRequestException } from '@nestjs/common';
import {
  attachAuditLogId,
  getAttachedAuditLogId,
  getHttpExceptionCode,
  getHttpExceptionMessage,
} from './http-exception-details';

describe('http-exception-details', () => {
  it('reads a machine-readable code from an HttpException body', () => {
    const error = new BadRequestException({
      code: 'CHECKLIST_DOC_UNREADABLE',
      message: 'No extractable text from the selected document.',
    });

    expect(getHttpExceptionCode(error)).toBe('CHECKLIST_DOC_UNREADABLE');
    expect(getHttpExceptionMessage(error)).toBe(
      'No extractable text from the selected document.',
    );
  });

  it('attaches an audit log id for the exception filter to forward', () => {
    const error = new BadRequestException({
      code: 'CHECKLIST_GENERATE_TIMEOUT',
      message: 'AI service request timed out',
    });

    attachAuditLogId(error, 'log-123');

    expect(getAttachedAuditLogId(error)).toBe('log-123');
    expect(error.getResponse()).toEqual(
      expect.objectContaining({ auditLogId: 'log-123' }),
    );
  });
});
