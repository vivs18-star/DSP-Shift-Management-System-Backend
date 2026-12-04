import {
  hasAdminTime,
  isAdminTimeReasonMissing,
  resolveIsAdminOnly,
} from './admin-time.util';

describe('admin-time.util', () => {
  it('treats shifts clocked against the Unity Admin client as Admin Time', () => {
    expect(
      resolveIsAdminOnly({
        requested: undefined,
        client: { firstName: 'Unity', lastName: 'Admin' },
      }),
    ).toBe(true);
    expect(
      resolveIsAdminOnly({
        requested: false,
        client: { firstName: 'Jane', lastName: 'Doe' },
      }),
    ).toBe(false);
    expect(resolveIsAdminOnly({ requested: 'true', client: null })).toBe(true);
    expect(resolveIsAdminOnly({ requested: true })).toBe(true);
    expect(resolveIsAdminOnly({})).toBe(false);
  });

  it('treats Unity Admin / admin-only visits as Admin Time', () => {
    expect(hasAdminTime({ isAdminOnly: true })).toBe(true);
  });

  it('detects Admin intervals and logs on mixed client shifts', () => {
    expect(hasAdminTime({ intervalTypes: ['LUNCH', 'ADMIN'] })).toBe(true);
    expect(hasAdminTime({ shiftLogStatuses: ['START', 'ADMIN_START'] })).toBe(
      true,
    );
    expect(hasAdminTime({ intervalTypes: ['LUNCH', 'BREAK'] })).toBe(false);
  });

  it('requires a non-empty Admin Time reason', () => {
    expect(isAdminTimeReasonMissing(null)).toBe(true);
    expect(isAdminTimeReasonMissing('   ')).toBe(true);
    expect(isAdminTimeReasonMissing('Training paperwork')).toBe(false);
  });
});
