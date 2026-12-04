import { IntegrationsService } from './integrations.service';

type WhereCall = { clause: string; params?: Record<string, unknown> };

const createQueryBuilderStub = (calls: WhereCall[]) => {
  const builder = {
    leftJoinAndSelect: () => builder,
    where: (clause: string, params?: Record<string, unknown>) => {
      calls.push({ clause, params });
      return builder;
    },
    andWhere: (clause: string, params?: Record<string, unknown>) => {
      calls.push({ clause, params });
      return builder;
    },
    orderBy: () => builder,
    getMany: () => Promise.resolve([]),
  };
  return builder;
};

const createService = (calls: WhereCall[]) => {
  const visitRepository = {
    createQueryBuilder: () => createQueryBuilderStub(calls),
  };
  return new IntegrationsService(
    visitRepository as never,
    {} as never,
    {} as never,
    {} as never,
  );
};

describe('IntegrationsService.geteXPRESExportRows filters', () => {
  it('casts the visit date without a "::" cast so TypeORM resolves the column', async () => {
    const calls: WhereCall[] = [];
    await createService(calls).geteXPRESExportRows('org-1', {
      startDate: '2026-08-04',
      endDate: '2026-08-28',
    });

    const dateClauses = calls.filter((call) =>
      call.clause.includes('COALESCE'),
    );
    expect(dateClauses).toHaveLength(2);
    for (const call of dateClauses) {
      expect(call.clause).toContain('CAST(visit.startedAt AS date)');
      expect(call.clause).not.toContain('::');
    }
    expect(dateClauses[0].params).toEqual({ startDate: '2026-08-04' });
    expect(dateClauses[1].params).toEqual({ endDate: '2026-08-28' });
  });

  it('excludes admin-only visits from eXPRES export rows', async () => {
    const calls: WhereCall[] = [];
    await createService(calls).geteXPRESExportRows('org-1', {});

    expect(calls).toEqual(
      expect.arrayContaining([
        {
          clause: 'visit.isAdminOnly = false',
        },
      ]),
    );
  });

  it('filters by client and DSP ids from either query form', async () => {
    const calls: WhereCall[] = [];
    await createService(calls).geteXPRESExportRows('org-1', {
      'clientId[]': ['client-1'],
      dspId: ['dsp-1'],
    });

    expect(calls).toEqual(
      expect.arrayContaining([
        {
          clause: 'visit.clientId IN (:...clientIds)',
          params: { clientIds: ['client-1'] },
        },
        {
          clause: 'visit.dspId IN (:...dspIds)',
          params: { dspIds: ['dsp-1'] },
        },
      ]),
    );
  });

  it('rejects an inverted date range', async () => {
    await expect(
      createService([]).geteXPRESExportRows('org-1', {
        startDate: '2026-08-28',
        endDate: '2026-08-04',
      }),
    ).rejects.toThrow('startDate must not be after endDate.');
  });

  it('filters by visit ids when provided', async () => {
    const calls: WhereCall[] = [];
    await createService(calls).geteXPRESExportRows('org-1', {
      visitId: ['visit-1', 'visit-2'],
    });

    expect(calls).toEqual(
      expect.arrayContaining([
        {
          clause: 'visit.id IN (:...visitIds)',
          params: { visitIds: ['visit-1', 'visit-2'] },
        },
      ]),
    );
  });
});
