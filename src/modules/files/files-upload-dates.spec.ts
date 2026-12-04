import { BadRequestException } from '@nestjs/common';
import { resolveFileUploadDates } from './files.service';

describe('resolveFileUploadDates', () => {
  it('defaults effective date to upload date and expiration to one year later', () => {
    expect(resolveFileUploadDates({ todayIso: '2026-06-18' })).toEqual({
      effectiveDate: '2026-06-18',
      expirationDate: '2027-06-18',
    });
  });

  it('accepts an effective date before the upload date', () => {
    expect(
      resolveFileUploadDates({
        effectiveDate: '2026-06-17',
        expirationDate: '2026-07-18',
        todayIso: '2026-06-18',
      }),
    ).toEqual({
      effectiveDate: '2026-06-17',
      expirationDate: '2026-07-18',
    });
  });

  it('rejects an expiration date before the upload date', () => {
    expect(() =>
      resolveFileUploadDates({
        effectiveDate: '2026-06-17',
        expirationDate: '2026-06-17',
        todayIso: '2026-06-18',
      }),
    ).toThrow(BadRequestException);
  });

  it('accepts an effective date equal to the upload date', () => {
    expect(
      resolveFileUploadDates({
        effectiveDate: '2026-06-18',
        expirationDate: '2026-07-18',
        todayIso: '2026-06-18',
      }),
    ).toEqual({
      effectiveDate: '2026-06-18',
      expirationDate: '2026-07-18',
    });
  });

  it('rejects an expiration date before the effective date', () => {
    expect(() =>
      resolveFileUploadDates({
        effectiveDate: '2026-06-18',
        expirationDate: '2026-06-17',
        todayIso: '2026-06-18',
      }),
    ).toThrow(BadRequestException);
  });
});
