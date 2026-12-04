import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { SyncRejectionKind } from './entities/sync-rejection.entity';
import {
  BulkVisitSyncResult,
  CLIENT_VISIT_ID_UNIQUE_INDEX,
  clientFacingReason,
  describeSyncFailure,
  isClientVisitIdConflict,
  normalizeClientVisitId,
  summarizeBulkSync,
} from './visit-bulk-sync.util';

const UUID = '7f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f';

function uniqueViolation(constraint: string): QueryFailedError {
  const driverError = Object.assign(new Error('duplicate key'), {
    code: '23505',
    constraint,
  });
  return new QueryFailedError('INSERT', [], driverError);
}

describe('visit-bulk-sync util', () => {
  describe('normalizeClientVisitId', () => {
    it('accepts a UUID string and trims it', () => {
      expect(normalizeClientVisitId(` ${UUID} `)).toBe(UUID);
    });

    it.each([undefined, null, '', 'abc', 42, { id: UUID }])(
      'rejects %p',
      (value) => {
        expect(normalizeClientVisitId(value)).toBeUndefined();
      },
    );
  });

  describe('describeSyncFailure', () => {
    it('treats 4xx HttpException as a permanent rejection with its message', () => {
      const failure = describeSyncFailure(
        new NotFoundException(`Client "${UUID}" not found`),
      );
      expect(failure).toEqual({
        kind: SyncRejectionKind.REJECTED,
        httpStatus: 404,
        code: null,
        reason: `Client "${UUID}" not found`,
      });
    });

    it('keeps the structured code from object bodies (blackout)', () => {
      const failure = describeSyncFailure(
        new BadRequestException({
          code: 'BLACKOUT_ACTIVE',
          message: 'You are in a blackout for "Dinner".',
          blackoutId: UUID,
        }),
      );
      expect(failure.kind).toBe(SyncRejectionKind.REJECTED);
      expect(failure.code).toBe('BLACKOUT_ACTIVE');
      expect(failure.reason).toBe('You are in a blackout for "Dinner".');
    });

    it('joins validation message arrays', () => {
      const failure = describeSyncFailure(
        new BadRequestException(['notes is required', 'status is invalid']),
      );
      expect(failure.reason).toBe('notes is required; status is invalid');
    });

    it('treats 5xx and non-HTTP errors as retryable errors', () => {
      expect(
        describeSyncFailure(new InternalServerErrorException('boom')).kind,
      ).toBe(SyncRejectionKind.ERROR);
      expect(describeSyncFailure(new Error('db down'))).toEqual({
        kind: SyncRejectionKind.ERROR,
        httpStatus: null,
        code: null,
        reason: 'db down',
      });
    });
  });

  describe('clientFacingReason', () => {
    it('echoes rejection reasons but hides internal error text', () => {
      expect(
        clientFacingReason(describeSyncFailure(new NotFoundException('nope'))),
      ).toBe('nope');
      expect(
        clientFacingReason(
          describeSyncFailure(new Error('relation "x" does not exist')),
        ),
      ).not.toContain('relation');
    });
  });

  describe('isClientVisitIdConflict', () => {
    it('matches a unique violation on the client visit id index only', () => {
      expect(
        isClientVisitIdConflict(uniqueViolation(CLIENT_VISIT_ID_UNIQUE_INDEX)),
      ).toBe(true);
      expect(isClientVisitIdConflict(uniqueViolation('PK_visits'))).toBe(false);
      expect(isClientVisitIdConflict(new Error('23505'))).toBe(false);
    });
  });

  describe('summarizeBulkSync', () => {
    const base: Omit<BulkVisitSyncResult, 'outcome'> = {
      id: null,
      tempId: null,
      clientVisitId: null,
      status: null,
      queuePosition: null,
    };

    it('lists saved, rejected and failed rows', () => {
      const { description, hasProblems } = summarizeBulkSync([
        { ...base, outcome: 'saved', id: 'v1' },
        { ...base, outcome: 'saved', id: 'v2', deduplicated: true },
        { ...base, outcome: 'rejected', clientVisitId: UUID },
        { ...base, outcome: 'failed', tempId: 7 },
      ]);
      expect(hasProblems).toBe(true);
      expect(description).toBe(
        'Bulk upserted 2 visits (1 already on server); rejected 1; failed 1' +
          `. Saved: v1, v2. Rejected: ${UUID}. Failed: temp:7`,
      );
    });

    it('reports no problems when everything saved', () => {
      const { description, hasProblems } = summarizeBulkSync([
        { ...base, outcome: 'saved', id: 'v1' },
      ]);
      expect(hasProblems).toBe(false);
      expect(description).toBe(
        'Bulk upserted 1 visits; rejected 0; failed 0. Saved: v1',
      );
    });
  });
});
