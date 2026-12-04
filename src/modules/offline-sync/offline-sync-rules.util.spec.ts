import {
  OfflineSyncActionType,
  OfflineSyncComplianceStatus,
} from './entities/offline-sync-action.entity';
import {
  decryptOfflineSyncPayload,
  encryptOfflineSyncPayload,
  offlineSyncPayloadHash,
} from './offline-sync-crypto.util';
import {
  assertNotFromFuture,
  computeNextRetryAt,
  initialCompliance,
  OFFLINE_SYNC_MAX_RETRIES,
  OfflineSyncConflictError,
  OfflineSyncInvalidError,
  parseBreakPayload,
  reconcileBreak,
} from './offline-sync-rules.util';
import { VisitBreakType } from '@modules/visit/entities/visit-break-interval.entity';

const SECRET = 'unit-test-secret';
const ctx = {
  orgId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  actionId: '11111111-1111-4111-8111-111111111111',
};
const MIN = 60 * 1000;

describe('offline sync crypto', () => {
  it('round-trips and hides the payload', () => {
    const enc = encryptOfflineSyncPayload({ details: 'private' }, ctx, SECRET);
    expect(enc.ciphertext).not.toContain('private');
    expect(decryptOfflineSyncPayload(enc, ctx, SECRET)).toEqual({
      details: 'private',
    });
  });

  it('cannot be moved onto another action or org', () => {
    const enc = encryptOfflineSyncPayload({ a: 1 }, ctx, SECRET);
    expect(() =>
      decryptOfflineSyncPayload(
        enc,
        { ...ctx, actionId: '22222222-2222-4222-8222-222222222222' },
        SECRET,
      ),
    ).toThrow();
    expect(() =>
      decryptOfflineSyncPayload(
        enc,
        { ...ctx, orgId: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb' },
        SECRET,
      ),
    ).toThrow();
  });

  it('hashes equal content equally regardless of key order', () => {
    expect(offlineSyncPayloadHash({ a: 1, b: 2 })).toBe(
      offlineSyncPayloadHash({ b: 2, a: 1 }),
    );
    expect(offlineSyncPayloadHash({ a: 1 })).not.toBe(
      offlineSyncPayloadHash({ a: 2 }),
    );
  });
});

describe('offline sync rules', () => {
  it('keeps time records unofficial pending EVV review', () => {
    expect(initialCompliance(OfflineSyncActionType.CLOCK_IN)).toEqual({
      complianceStatus: OfflineSyncComplianceStatus.PENDING_REVIEW,
      official: false,
    });
    expect(initialCompliance(OfflineSyncActionType.INCIDENT).complianceStatus).toBe(
      OfflineSyncComplianceStatus.NOT_REQUIRED,
    );
  });

  it('flags device times too far in the future as a conflict', () => {
    const now = new Date('2026-11-14T12:00:00.000Z');
    expect(() =>
      assertNotFromFuture(new Date(now.getTime() + 4 * MIN), now, 5 * MIN),
    ).not.toThrow();
    expect(() =>
      assertNotFromFuture(new Date(now.getTime() + 6 * MIN), now, 5 * MIN),
    ).toThrow(OfflineSyncConflictError);
  });

  it('backs off exponentially and stops after the retry limit', () => {
    const now = new Date('2026-11-14T12:00:00.000Z');
    const first = computeNextRetryAt(1, now)!.getTime() - now.getTime();
    const second = computeNextRetryAt(2, now)!.getTime() - now.getTime();
    expect(second).toBe(first * 2);
    expect(computeNextRetryAt(OFFLINE_SYNC_MAX_RETRIES, now)).toBeNull();
  });

  it('validates break payloads', () => {
    expect(() =>
      parseBreakPayload({
        startedAt: '2026-11-14T11:00:00.000Z',
        endedAt: '2026-11-14T10:00:00.000Z',
      }),
    ).toThrow(OfflineSyncInvalidError);
  });

  it('matches an identical break and conflicts on an overlapping one', () => {
    const incoming = parseBreakPayload({
      type: 'lunch',
      startedAt: '2026-11-14T11:00:00.000Z',
      endedAt: '2026-11-14T11:30:00.000Z',
    });
    const same = {
      id: 'b1',
      type: VisitBreakType.LUNCH,
      startedAt: new Date('2026-11-14T11:01:00.000Z'),
      endedAt: new Date('2026-11-14T11:29:00.000Z'),
    };
    expect(reconcileBreak([same], incoming, 5 * MIN)).toBe(same);

    const other = {
      id: 'b2',
      type: VisitBreakType.BREAK,
      startedAt: new Date('2026-11-14T11:10:00.000Z'),
      endedAt: new Date('2026-11-14T11:20:00.000Z'),
    };
    expect(() => reconcileBreak([other], incoming, 5 * MIN)).toThrow(
      OfflineSyncConflictError,
    );
    expect(reconcileBreak([], incoming, 5 * MIN)).toBeNull();
  });
});
