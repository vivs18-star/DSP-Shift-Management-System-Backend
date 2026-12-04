import { RbacModule } from '@common/constants';
import {
  SHIFT_STATIC_FIELDS,
  filterCatalogForPermissions,
  sanitizeDashboardColumns,
  sanitizeDefinition,
  type ReportSourceDef,
} from './report-definition';
import { canSeeSavedReport, isShareAdmin } from './report-access';
import { SavedReportShareTargetType } from './entities/saved-report-share.entity';

const shifts: ReportSourceDef = {
  key: 'SHIFTS',
  label: 'Shifts',
  rbacModule: RbacModule.WORK,
  fields: SHIFT_STATIC_FIELDS,
};

describe('saved report definition', () => {
  it('hides sources the role cannot view', () => {
    const catalog = filterCatalogForPermissions([shifts], {}, false);
    expect(catalog).toEqual([]);
  });

  it('keeps sources the role can view', () => {
    const catalog = filterCatalogForPermissions(
      [shifts],
      { WORK: { canView: true } },
      false,
    );
    expect(catalog).toHaveLength(1);
    expect(catalog[0].fields.length).toBe(SHIFT_STATIC_FIELDS.length);
  });

  it('drops columns outside the caller catalog', () => {
    const definition = sanitizeDefinition(
      {
        source: 'SHIFTS',
        columns: [
          { key: 'startedAt' },
          { key: 'billingAmount' },
          { key: 'notes' },
        ],
      },
      [shifts],
    );
    expect(definition.columns.map((column) => column.key)).toEqual([
      'startedAt',
      'notes',
    ]);
  });

  it('keeps search, sort, and groupBy fields that exist on the source', () => {
    const definition = sanitizeDefinition(
      {
        source: 'SHIFTS',
        columns: [{ key: 'startedAt' }],
        sort: [{ field: 'dspName', dir: 'desc' }],
        groupBy: ['clientName', 'unknownField'],
        search: '  portland  ',
      },
      [shifts],
    );
    expect(definition.sort).toEqual([{ field: 'dspName', dir: 'desc' }]);
    expect(definition.groupBy).toEqual(['clientName']);
    expect(definition.search).toBe('portland');
  });

  it('rejects a source that is not in catalog', () => {
    expect(() =>
      sanitizeDefinition(
        { source: 'SHIFTS', columns: [{ key: 'startedAt' }] },
        [],
      ),
    ).toThrow('REPORT_SOURCE_NOT_ALLOWED');
  });

  it('keeps dashboard columns that exist on the report', () => {
    expect(
      sanitizeDashboardColumns(['startedAt', 'secret'], {
        source: 'SHIFTS',
        columns: [{ key: 'startedAt' }, { key: 'notes' }],
      }),
    ).toEqual(['startedAt']);
  });
});

describe('saved report access', () => {
  it('allows only Admin and SuperAdmin to share', () => {
    expect(isShareAdmin('ADMIN')).toBe(true);
    expect(isShareAdmin('SUPERADMIN')).toBe(true);
    expect(isShareAdmin('CARE_COORDINATOR')).toBe(false);
    expect(isShareAdmin('CUSTOM_MANAGER')).toBe(false);
  });

  it('lets the owner, admin, or a shared role see a report', () => {
    expect(
      canSeeSavedReport({
        role: 'DSP',
        userId: 'u1',
        createdBy: 'u1',
        shares: [],
      }),
    ).toBe(true);
    expect(
      canSeeSavedReport({
        role: 'ADMIN',
        userId: 'u2',
        createdBy: 'u1',
        shares: [],
      }),
    ).toBe(true);
    expect(
      canSeeSavedReport({
        role: 'DSP',
        userId: 'u3',
        roleId: 'r1',
        createdBy: 'u1',
        shares: [
          {
            targetType: SavedReportShareTargetType.ROLE,
            targetId: 'r1',
          },
        ],
      }),
    ).toBe(true);
    expect(
      canSeeSavedReport({
        role: 'DSP',
        userId: 'u3',
        roleId: 'r2',
        createdBy: 'u1',
        shares: [],
      }),
    ).toBe(false);
  });
});
