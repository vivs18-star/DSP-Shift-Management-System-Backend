import {
  CLIENT_STATIC_FIELDS,
  DSP_STATIC_FIELDS,
  STATIC_REPORT_SOURCES,
  filterCatalogForPermissions,
  resolveSourceKey,
  sanitizeDefinition,
} from './report-definition';
import {
  applyClientScopeAndFilters,
  applyDspScopeAndFilters,
  mapClientRow,
  mapDspRow,
} from './report-entities.runner';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';

const mockQuery = () => ({
  andWhere: jest.fn().mockReturnThis(),
});

describe('report dataset registry', () => {
  it('exposes Shifts, Clients and DSPs to SuperAdmin', () => {
    const catalog = filterCatalogForPermissions(
      STATIC_REPORT_SOURCES,
      {},
      true,
    );
    expect(catalog.map((source) => source.key)).toEqual([
      'SHIFTS',
      'CLIENTS',
      'DSPS',
    ]);
  });

  it('only exposes datasets the role can view', () => {
    const catalog = filterCatalogForPermissions(
      STATIC_REPORT_SOURCES,
      { CLIENTS: { canView: true } },
      false,
    );
    expect(catalog.map((source) => source.key)).toEqual(['CLIENTS']);
  });

  it('rejects a dataset outside the caller scope', () => {
    const catalog = filterCatalogForPermissions(
      STATIC_REPORT_SOURCES,
      { WORK: { canView: true } },
      false,
    );
    expect(() =>
      sanitizeDefinition(
        { source: 'DSPS', columns: [{ key: 'dspName' }] },
        catalog,
      ),
    ).toThrow('REPORT_SOURCE_NOT_ALLOWED');
  });

  it('defaults legacy reports without a source to Shifts', () => {
    expect(resolveSourceKey({})).toBe('SHIFTS');
    const definition = sanitizeDefinition(
      { columns: [{ key: 'startedAt' }] },
      STATIC_REPORT_SOURCES,
    );
    expect(definition.source).toBe('SHIFTS');
  });

  it('never exposes sensitive fields', () => {
    const keys = [...CLIENT_STATIC_FIELDS, ...DSP_STATIC_FIELDS].map(
      (field) => field.key,
    );
    for (const key of keys) {
      expect(key.toLowerCase()).not.toMatch(/password|token|otp/);
    }
  });
});

describe('client dataset', () => {
  it('limits care coordinators to their clients', () => {
    const query = mockQuery();
    applyClientScopeAndFilters(query as never, [], { clientIds: ['c1'] });
    expect(query.andWhere).toHaveBeenCalledWith(
      'patient.id IN (:...clientIds)',
      { clientIds: ['c1'] },
    );
  });

  it('returns nothing when the coordinator has no clients', () => {
    const query = mockQuery();
    applyClientScopeAndFilters(query as never, [], { clientIds: [] });
    expect(query.andWhere).toHaveBeenCalledWith('1 = 0');
  });

  it('limits DSPs to assigned clients', () => {
    const query = mockQuery();
    applyClientScopeAndFilters(query as never, [], { dspId: 'd1' });
    expect(query.andWhere.mock.calls[0][0]).toContain('caregiver_patient');
    expect(query.andWhere.mock.calls[0][1]).toEqual({ scopedDspId: 'd1' });
  });

  it('maps one value per field', () => {
    const row = mapClientRow({
      firstName: 'Ann',
      lastName: 'Lee',
      status: 'ACTIVE',
      evvException: true,
      availableHours: 12.5,
    } as unknown as Patient);
    expect(row.clientName).toBe('Ann Lee');
    expect(row.status).toBe('ACTIVE');
    expect(row.evvException).toBe('Yes');
    expect(row.availableHours).toBe('12.5');
  });
});

describe('DSP dataset', () => {
  it('limits a DSP to their own record', () => {
    const query = mockQuery();
    applyDspScopeAndFilters(
      query as never,
      [{ field: 'dspName', op: 'in', value: ['other'] }],
      { dspId: 'd1' },
    );
    expect(query.andWhere).toHaveBeenCalledWith('dsp.id = :scopedDspId', {
      scopedDspId: 'd1',
    });
    expect(query.andWhere).toHaveBeenCalledTimes(1);
  });

  it('filters by selected DSP ids and ignores All', () => {
    const query = mockQuery();
    applyDspScopeAndFilters(
      query as never,
      [{ field: 'dspName', op: 'in', value: ['all'] }],
      {},
    );
    expect(query.andWhere).not.toHaveBeenCalled();
    applyDspScopeAndFilters(
      query as never,
      [{ field: 'dspName', op: 'in', value: ['d2'] }],
      {},
    );
    expect(query.andWhere).toHaveBeenCalledWith('dsp.id IN (:...dspIds)', {
      dspIds: ['d2'],
    });
  });

  it('maps DSP values without credentials', () => {
    const row = mapDspRow({
      firstName: 'Bo',
      lastName: 'Ray',
      email: 'bo@example.com',
      password: 'secret',
    } as unknown as User);
    expect(row.dspName).toBe('Bo Ray');
    expect(row.email).toBe('bo@example.com');
    expect(Object.values(row)).not.toContain('secret');
  });
});
