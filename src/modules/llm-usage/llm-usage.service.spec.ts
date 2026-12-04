import { BadRequestException } from '@nestjs/common';
import { Brackets } from 'typeorm';
import { FEATURE_AREAS } from './llm-usage.constants';
import type {
  LlmUsageQueryDto,
  LlmUsageRecordsQueryDto,
} from './dto/llm-usage-query.dto';
import {
  LlmUsageService,
  resolveRange,
  toSummaryRow,
} from './llm-usage.service';

const ORG_ID = '00000000-0000-4000-8000-000000000001';

// Pin "now" after every fixture date so the future-end-date guard never
// trips on fixed test ranges. Promises are not faked, so async code runs.
beforeAll(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-15T12:00:00.000Z'),
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterAll(() => {
  jest.useRealTimers();
});

interface Canned {
  rawMany?: unknown[];
  rawOne?: Record<string, unknown>;
  manyAndCount?: [unknown[], number];
}

interface RecordedCall {
  method: string;
  args: unknown[];
}

function makeQb(canned: Canned) {
  const calls: RecordedCall[] = [];
  const qb: Record<string, unknown> = { calls };
  const chain =
    (method: string) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
      return qb;
    };
  for (const method of [
    'where',
    'andWhere',
    'orWhere',
    'select',
    'addSelect',
    'leftJoin',
    'leftJoinAndSelect',
    'groupBy',
    'addGroupBy',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
    'setParameters',
  ]) {
    qb[method] = jest.fn(chain(method));
  }
  qb.getRawMany = jest.fn(() => Promise.resolve(canned.rawMany ?? []));
  qb.getRawOne = jest.fn(() => Promise.resolve(canned.rawOne ?? {}));
  qb.getManyAndCount = jest.fn(() =>
    Promise.resolve(canned.manyAndCount ?? [[], 0]),
  );
  qb.getCount = jest.fn(() => Promise.resolve(0));
  return qb;
}

type Qb = ReturnType<typeof makeQb>;

function makeRepo(queue: Canned[] = []) {
  const builders: Qb[] = [];
  const pending = [...queue];
  const repo = {
    createQueryBuilder: jest.fn(() => {
      const qb = makeQb(pending.shift() ?? {});
      builders.push(qb);
      return qb;
    }),
  };
  return { repo, builders };
}

function makeService(queue: Canned[] = []) {
  const { repo, builders } = makeRepo(queue);
  const service = new LlmUsageService(repo as never);
  return { service, repo, builders };
}

// Dashboard tests use a range-only query (featureArea omitted = no filter).
const RANGE_ONLY: LlmUsageQueryDto = {
  startDate: '2026-11-01',
  endDate: '2026-11-07',
  feature: [],
  model: [],
  status: [],
  userId: [],
};

const KPI_RAW = {
  calls: '4',
  failures: '1',
  inputTokens: '60',
  outputTokens: '40',
  totalTokens: '100',
  avgLatencyMs: '120.5',
  p95LatencyMs: '200',
  estCost: '0.12340000',
  firstAt: '2026-11-01T00:00:00.000Z',
  lastAt: '2026-11-07T00:00:00.000Z',
};

function dashboardQueue(overrides: Canned[] = []): Canned[] {
  // Order: kpis, byFeature, daily, dailyStatus, byUser, byModel,
  // statusByFeature, errors, latencyByFeature, missingTokenCalls
  const defaults: Canned[] = [
    { rawOne: KPI_RAW },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawMany: [] },
    { rawOne: { calls: '0' } },
  ];
  return defaults.map((d, i) => overrides[i] ?? d);
}

function allCalls(builders: Qb[]): RecordedCall[] {
  return builders.flatMap((b) => b.calls as RecordedCall[]);
}

describe('resolveRange', () => {
  it('rejects an end date in the future (400)', () => {
    const now = new Date('2026-11-05T12:00:00.000Z');
    expect(() =>
      resolveRange({ startDate: '2026-11-01', endDate: '2026-11-06' }, now),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveRange({ startDate: '2026-11-01', endDate: '2026-11-05' }, now),
    ).not.toThrow();
  });

  it('is end-exclusive: endDate day is included via next-day end', () => {
    const { start, end } = resolveRange({
      startDate: '2026-11-01',
      endDate: '2026-11-07',
    });
    expect(start.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-08T00:00:00.000Z');
  });

  it('rejects a 93-day range', () => {
    expect(() =>
      resolveRange({ startDate: '2026-01-01', endDate: '2026-04-03' }),
    ).toThrow(BadRequestException);
  });

  it('accepts exactly 92 days', () => {
    expect(() =>
      resolveRange({ startDate: '2026-01-01', endDate: '2026-04-02' }),
    ).not.toThrow();
  });

  it('rejects end before start', () => {
    expect(() =>
      resolveRange({ startDate: '2026-11-07', endDate: '2026-11-01' }),
    ).toThrow(BadRequestException);
  });

  it('defaults to a 7-day window ending tomorrow (UTC) when omitted', () => {
    const { start, end } = resolveRange({});
    expect(end.getTime() - start.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe('toSummaryRow', () => {
  it('maps numeric strings, rounds failure rate to 1dp and avg tokens to 0dp', () => {
    const row = toSummaryRow({ ...KPI_RAW });
    expect(row.calls).toBe(4);
    expect(row.failures).toBe(1);
    expect(row.failureRatePct).toBe(25);
    expect(row.totalTokens).toBe(100);
    expect(row.avgTokensPerCall).toBe(25);
    expect(row.estCost).toBe(0.1234);
    expect(row.p95LatencyMs).toBe(200);
  });

  it('keeps estCost null when there are no priced calls', () => {
    expect(toSummaryRow({ ...KPI_RAW, estCost: null }).estCost).toBeNull();
  });

  it('zeroes derived rates when there are no calls', () => {
    const row = toSummaryRow({});
    expect(row.calls).toBe(0);
    expect(row.failureRatePct).toBe(0);
    expect(row.avgTokensPerCall).toBe(0);
    expect(row.estCost).toBeNull();
    expect(row.firstAt).toBeNull();
  });
});

describe('LlmUsageService.getDashboard', () => {
  it('binds orgId and the requestedAt range on every query builder', async () => {
    const { service, builders } = makeService(dashboardQueue());
    await service.getDashboard(ORG_ID, RANGE_ONLY);

    expect(builders.length).toBeGreaterThan(0);
    for (const qb of builders) {
      const calls = qb.calls as RecordedCall[];
      const where = calls.find((c) => c.method === 'where');
      expect(where?.args[0]).toContain('u.orgId = :orgId');
      expect(where?.args[1]).toEqual({ orgId: ORG_ID });
      const range = calls.find(
        (c) =>
          c.method === 'andWhere' &&
          typeof c.args[0] === 'string' &&
          c.args[0].includes(
            'u.requestedAt >= :start AND u.requestedAt < :end',
          ),
      );
      expect(range).toBeDefined();
      const params = range?.args[1] as { start: Date; end: Date };
      expect(params.start.toISOString()).toBe('2026-11-01T00:00:00.000Z');
      expect(params.end.toISOString()).toBe('2026-11-08T00:00:00.000Z');
    }
    // No filter value is ever interpolated into SQL text.
    for (const call of allCalls(builders)) {
      if (typeof call.args[0] === 'string') {
        expect(call.args[0]).not.toContain(ORG_ID);
      }
    }
  });

  it('maps KPI raw row through toSummaryRow', async () => {
    const { service } = makeService(dashboardQueue());
    const dashboard = await service.getDashboard(ORG_ID, RANGE_ONLY);
    expect(dashboard.kpis.failureRatePct).toBe(25);
    expect(dashboard.kpis.estCost).toBe(0.1234);
    expect(dashboard.kpis.calls).toBe(4);
  });

  it('buckets unknown features into Other in byFeatureArea', async () => {
    const featureRow = (feature: string, calls: string, total: string) => ({
      feature,
      calls,
      failures: '0',
      inputTokens: total,
      outputTokens: '0',
      totalTokens: total,
      avgLatencyMs: '10',
      p95LatencyMs: '10',
      estCost: null,
      firstAt: '2026-11-01T00:00:00.000Z',
      lastAt: '2026-11-01T01:00:00.000Z',
    });
    const { service } = makeService(
      dashboardQueue([
        {},
        {
          rawMany: [
            featureRow('rephrase', '2', '50'),
            featureRow('mystery_feature', '3', '70'),
          ],
        },
      ]),
    );
    const dashboard = await service.getDashboard(ORG_ID, RANGE_ONLY);
    const other = dashboard.byFeatureArea.find(
      (r) => r.featureArea === 'Other',
    );
    expect(other?.calls).toBe(3);
    expect(other?.totalTokens).toBe(70);
    expect(
      dashboard.byFeatureArea.find((r) => r.featureArea === 'Writing assist')
        ?.calls,
    ).toBe(2);
    const mystery = dashboard.byFeature.find(
      (r) => r.feature === 'mystery_feature',
    );
    expect(mystery?.featureArea).toBe('Other');
    expect(mystery?.featureLabel).toBe('mystery_feature');
  });

  it('maps daily tokens by feature label and by area (incl. Other)', async () => {
    const { service } = makeService(
      dashboardQueue([
        {},
        {},
        {
          rawMany: [
            { day: '2026-11-01', feature: 'rephrase', totalTokens: '10' },
            { day: '2026-11-01', feature: 'mystery_feature', totalTokens: '5' },
          ],
        },
      ]),
    );
    const dashboard = await service.getDashboard(ORG_ID, RANGE_ONLY);
    expect(dashboard.dailyTokensByFeature).toEqual(
      expect.arrayContaining([
        { day: '2026-11-01', featureArea: 'Rephrase', totalTokens: 10 },
        { day: '2026-11-01', featureArea: 'mystery_feature', totalTokens: 5 },
      ]),
    );
    expect(dashboard.dailyTokensByArea).toEqual(
      expect.arrayContaining([
        { day: '2026-11-01', featureArea: 'Writing assist', totalTokens: 10 },
        { day: '2026-11-01', featureArea: 'Other', totalTokens: 5 },
      ]),
    );
  });

  it("builds a NOT IN clause with all known features for featureArea 'Other'", async () => {
    const { service, builders } = makeService(dashboardQueue());
    await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Other'],
    });
    const known = Object.values(FEATURE_AREAS).flat();
    const notIn = allCalls(builders).find(
      (c) =>
        typeof c.args[0] === 'string' &&
        c.args[0].includes('u.feature NOT IN (:...knownFeatures)'),
    );
    expect(notIn).toBeDefined();
    expect(
      (notIn?.args[1] as { knownFeatures: string[] }).knownFeatures,
    ).toEqual(expect.arrayContaining([...known]));
    expect(
      (notIn?.args[1] as { knownFeatures: string[] }).knownFeatures,
    ).toHaveLength(known.length);
  });

  it("ORs expanded known features with the 'Other' NOT IN clause via Brackets", async () => {
    const { service, builders } = makeService(dashboardQueue());
    await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Other', 'Writing assist'],
    });
    const bracketCall = allCalls(builders).find(
      (c) => c.args[0] instanceof Brackets,
    );
    expect(bracketCall).toBeDefined();
    const subCalls: RecordedCall[] = [];
    const sub = {
      where: (...args: unknown[]) => {
        subCalls.push({ method: 'where', args });
        return sub;
      },
      orWhere: (...args: unknown[]) => {
        subCalls.push({ method: 'orWhere', args });
        return sub;
      },
    };
    (bracketCall?.args[0] as Brackets).whereFactory(sub as never);
    expect(subCalls[0].args[0]).toContain('u.feature IN (:...features)');
    expect((subCalls[0].args[1] as { features: string[] }).features).toEqual([
      'rephrase',
    ]);
    expect(subCalls[1].args[0]).toContain(
      'u.feature NOT IN (:...knownFeatures)',
    );
    expect(
      (subCalls[1].args[1] as { knownFeatures: string[] }).knownFeatures,
    ).toContain('rephrase');
  });

  it('short-circuits to an empty dashboard without querying when all areas are unknown', async () => {
    const { service, repo } = makeService();
    const dashboard = await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Nope'],
    });
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(dashboard.kpis.calls).toBe(0);
    expect(dashboard.kpis.estCost).toBeNull();
    expect(dashboard.byFeature).toEqual([]);
    expect(dashboard.byFeatureArea).toEqual([]);
    expect(dashboard.dailyTokensByArea).toEqual([]);
    expect(dashboard.dailyTokensByFeature).toEqual([]);
    expect(dashboard.reliability.missingTokenCalls).toBe(0);
  });

  it('intersects explicit features with featureArea when both are provided', async () => {
    const { service, builders } = makeService(dashboardQueue());
    await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Writing assist'],
      feature: ['rephrase', 'knowledge_agent'],
    });
    const inClause = allCalls(builders).find(
      (c) =>
        typeof c.args[0] === 'string' &&
        c.args[0].includes('u.feature IN (:...features)'),
    );
    expect(inClause).toBeDefined();
    expect((inClause?.args[1] as { features: string[] }).features).toEqual([
      'rephrase',
    ]);
  });

  it("intersects explicit features with featureArea 'Other' for unknown features only", async () => {
    const { service, builders } = makeService(dashboardQueue());
    await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Other'],
      feature: ['mystery_feature', 'rephrase'],
    });
    const inClause = allCalls(builders).find(
      (c) =>
        typeof c.args[0] === 'string' &&
        c.args[0].includes('u.feature IN (:...features)'),
    );
    expect(inClause).toBeDefined();
    expect((inClause?.args[1] as { features: string[] }).features).toEqual([
      'mystery_feature',
    ]);
  });

  it('short-circuits when explicit features and featureArea intersect to nothing', async () => {
    const { service, repo } = makeService();
    const dashboard = await service.getDashboard(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Writing assist'],
      feature: ['knowledge_agent'],
    });
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(dashboard.kpis.calls).toBe(0);
  });

  it('rounds re-aggregated byFeatureArea estCost to 8 decimal places', async () => {
    const featureRow = (
      feature: string,
      estCost: string,
    ): Record<string, string | null> => ({
      feature,
      calls: '1',
      failures: '0',
      inputTokens: '0',
      outputTokens: '0',
      totalTokens: '0',
      avgLatencyMs: null,
      p95LatencyMs: null,
      estCost,
      firstAt: null,
      lastAt: null,
    });
    const { service } = makeService(
      dashboardQueue([
        {},
        {
          rawMany: [
            featureRow('classify_intent', '0.10000000'),
            featureRow('knowledge_agent', '0.20000000'),
          ],
        },
      ]),
    );
    const dashboard = await service.getDashboard(ORG_ID, RANGE_ONLY);
    const helpChat = dashboard.byFeatureArea.find(
      (r) => r.featureArea === 'Help chat',
    );
    expect(helpChat?.estCost).toBe(0.3);
    expect(String(helpChat?.estCost)).not.toContain('0000000000000');
  });
});

describe('LlmUsageService.getRecords', () => {
  const entity = {
    id: 'rec-1',
    requestedAt: new Date('2026-11-02T10:00:00.000Z'),
    feature: 'mystery_feature',
    provider: 'bedrock',
    modelId: 'model-1',
    requestStatus: 'success',
    durationMs: 42,
    inputTokens: 10,
    outputTokens: 5,
    totalTokens: 15,
    estimatedInputCost: '0.01000000',
    estimatedOutputCost: '0.02000000',
    estimatedTotalCost: '0.03000000',
    errorCategory: null,
    correlationId: 'corr-1',
    callerUserId: 'user-1',
    callerUser: { firstName: 'Ada', lastName: 'Lovelace' },
  };

  it('caps limit at 100, orders by requestedAt DESC, and maps rows', async () => {
    const { service, builders } = makeService([
      { manyAndCount: [[entity], 1] },
    ]);
    const query: LlmUsageRecordsQueryDto = {
      ...RANGE_ONLY,
      page: 1,
      limit: 500,
    };
    const page = await service.getRecords(ORG_ID, query);

    const calls = builders[0].calls as RecordedCall[];
    expect(calls.find((c) => c.method === 'take')?.args[0]).toBe(100);
    expect(calls.find((c) => c.method === 'skip')?.args[0]).toBe(0);
    const order = calls.find((c) => c.method === 'orderBy');
    expect(order?.args[0]).toContain('u.requestedAt');
    expect(order?.args[1]).toBe('DESC');

    expect(page).toMatchObject({ total: 1, page: 1, limit: 100 });
    expect(page.items[0]).toMatchObject({
      id: 'rec-1',
      requestedAt: '2026-11-02T10:00:00.000Z',
      featureArea: 'Other',
      featureLabel: 'mystery_feature',
      estimatedTotalCost: 0.03,
      estimatedInputCost: 0.01,
      userLabel: 'Ada Lovelace',
      callerUserId: 'user-1',
    });
  });

  it('short-circuits without querying when all areas are unknown', async () => {
    const { service, repo } = makeService();
    const page = await service.getRecords(ORG_ID, {
      ...RANGE_ONLY,
      featureArea: ['Nope'],
      page: 2,
      limit: 10,
    });
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(page).toEqual({ items: [], total: 0, page: 2, limit: 10 });
  });

  it('falls back to caller id then (unknown) for userLabel', async () => {
    const noUser = { ...entity, callerUser: null };
    const { service } = makeService([{ manyAndCount: [[noUser], 1] }]);
    const page = await service.getRecords(ORG_ID, {
      ...RANGE_ONLY,
      page: 1,
      limit: 50,
    });
    expect(page.items[0].userLabel).toBe('user-1');
  });
});

describe('LlmUsageService.getFilterOptions', () => {
  it('returns distinct features/models/statuses/users bound by org and range', async () => {
    const { service, builders } = makeService([
      { rawMany: [{ feature: 'rephrase' }, { feature: 'knowledge_agent' }] },
      { rawMany: [{ modelId: 'model-1' }] },
      { rawMany: [{ status: 'success' }] },
      { rawMany: [{ userId: 'user-1', userLabel: 'Ada Lovelace' }] },
    ]);
    const options = await service.getFilterOptions(ORG_ID, RANGE_ONLY);
    expect(options).toEqual({
      features: ['rephrase', 'knowledge_agent'],
      models: ['model-1'],
      statuses: ['success'],
      users: [{ id: 'user-1', label: 'Ada Lovelace' }],
    });
    for (const qb of builders) {
      const where = (qb.calls as RecordedCall[]).find(
        (c) => c.method === 'where',
      );
      expect(where?.args[1]).toEqual({ orgId: ORG_ID });
    }
  });
});
