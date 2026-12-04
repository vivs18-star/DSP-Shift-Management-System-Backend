import { SHIFT_STATUS } from '@common/constants';
import {
  DSP_VISIT_LIST_DEFAULT_LIMIT,
  VISIT_HISTORY_MAX_LIMIT,
  buildHistoryPageMeta,
  needsTrackingLogs,
  resolveDeltaSyncedAt,
  resolveHistoryPage,
  withoutRelationColumns,
} from './visit-history-page.util';

describe('visit history paging (MED-BUG-13)', () => {
  it('defaults the page and limit when none is sent', () => {
    expect(resolveHistoryPage({}, DSP_VISIT_LIST_DEFAULT_LIMIT)).toEqual({
      page: 1,
      limit: DSP_VISIT_LIST_DEFAULT_LIMIT,
      skip: 0,
    });
  });

  it('caps a huge limit so one request cannot pull every visit', () => {
    const page = resolveHistoryPage({ page: '3', limit: '100000' }, 50);
    expect(page.limit).toBe(VISIT_HISTORY_MAX_LIMIT);
    expect(page.skip).toBe(2 * VISIT_HISTORY_MAX_LIMIT);
  });

  it('ignores invalid page and limit values', () => {
    expect(resolveHistoryPage({ page: 'abc', limit: '-4' }, 25)).toEqual({
      page: 1,
      limit: 25,
      skip: 0,
    });
  });

  it('reports whether more rows follow', () => {
    const page = resolveHistoryPage({ page: 1, limit: 10 }, 10);
    expect(buildHistoryPageMeta(25, page, 10)).toEqual({
      total: 25,
      page: 1,
      limit: 10,
      hasMore: true,
    });
    expect(buildHistoryPageMeta(10, page, 10).hasMore).toBe(false);
  });

  it('drops relation names from columns[]', () => {
    expect(
      withoutRelationColumns(['patient', 'shiftLogHistory', 'startedAt']),
    ).toEqual(['startedAt']);
  });

  it('loads tracking logs only for in-progress visits', () => {
    expect(needsTrackingLogs(SHIFT_STATUS.RUNNING)).toBe(true);
    expect(needsTrackingLogs(SHIFT_STATUS.COMPLETED)).toBe(false);
    expect(needsTrackingLogs(null)).toBe(false);
  });

  it('resumes a cut delta page from its last change, not from now', () => {
    const captured = '2026-11-14T12:00:00.000Z';
    const visits = [
      { updatedAt: new Date('2026-11-01T00:00:00.000Z') },
      { updatedAt: new Date('2026-11-02T00:00:00.000Z') },
    ];
    expect(resolveDeltaSyncedAt(captured, visits, true)).toBe(
      '2026-11-02T00:00:00.000Z',
    );
    expect(resolveDeltaSyncedAt(captured, visits, false)).toBe(captured);
  });
});
