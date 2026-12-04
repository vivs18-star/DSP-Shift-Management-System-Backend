/**
 * LLM Usage reporting endpoints (HTTP e2e).
 * Real controller, RolesGuard, ValidationPipe and LlmUsageService; the JWT
 * guard and repositories are stubbed, so no database is required.
 *
 * Run: npm run test:e2e -- --testPathPatterns=llm-usage --runInBand --forceExit
 */
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Roles } from '../src/common/constants';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { LlmUsageRecord } from '../src/modules/ai-assist/entities/llm-usage-record.entity';
import { LlmUsageController } from '../src/modules/llm-usage/llm-usage.controller';
import { LlmUsageService } from '../src/modules/llm-usage/llm-usage.service';
import { User } from '../src/modules/user/entities/user.entity';

const ORG_ID = '00000000-0000-4000-8000-0000000000aa';
const OTHER_ORG_ID = '00000000-0000-4000-8000-0000000000bb';
const USERS: Record<string, Roles> = {
  'super-admin': Roles.SUPERADMIN,
  admin: Roles.ADMIN,
  dsp: Roles.DSP,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

/** Chainable query-builder stub that yields empty aggregates. */
function makeQb(orgIds: unknown[]) {
  const qb: Record<string, unknown> = {};
  const chain = () => qb;
  for (const method of [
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
  ]) {
    qb[method] = jest.fn(chain);
  }
  qb.where = jest.fn((_sql: string, params?: { orgId?: unknown }) => {
    orgIds.push(params?.orgId);
    return qb;
  });
  qb.getRawMany = jest.fn(() => Promise.resolve([]));
  qb.getRawOne = jest.fn(() => Promise.resolve({ calls: '0' }));
  qb.getManyAndCount = jest.fn(() => Promise.resolve([[], 0]));
  return qb;
}

describe('LLM Usage endpoints (e2e)', () => {
  let app: INestApplication<App>;
  const orgIds: unknown[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LlmUsageController],
      providers: [
        LlmUsageService,
        RolesGuard,
        {
          provide: getRepositoryToken(LlmUsageRecord),
          useValue: { createQueryBuilder: jest.fn(() => makeQb(orgIds)) },
        },
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: jest.fn(({ where }: { where: { id: string } }) => {
              const slug = USERS[where.id];
              return Promise.resolve(
                slug ? { id: where.id, role: { slug } } : null,
              );
            }),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          const req = ctx
            .switchToHttp()
            .getRequest<{ headers: Record<string, string>; user?: unknown }>();
          const id = req.headers['x-test-user'];
          req.user = { id, org_id: ORG_ID };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    orgIds.length = 0;
  });

  const range = () => ({ startDate: isoDay(-7), endDate: isoDay(-1) });

  it.each(['admin', 'dsp'])(
    'returns 403 for non-SUPERADMIN role %s',
    async (user) => {
      for (const path of ['dashboard', 'records', 'filter-options']) {
        await request(app.getHttpServer())
          .get(`/llm-usage/${path}`)
          .query(range())
          .set('x-test-user', user)
          .expect(403);
      }
    },
  );

  it('returns the dashboard shape for SUPERADMIN', async () => {
    const res = await request(app.getHttpServer())
      .get('/llm-usage/dashboard')
      .query(range())
      .set('x-test-user', 'super-admin')
      .expect(200);

    const data = res.body.data;
    expect(data.kpis).toMatchObject({
      calls: 0,
      failures: 0,
      failureRatePct: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estCost: null,
    });
    expect(data).toEqual(
      expect.objectContaining({
        dailyTokensByArea: [],
        dailyTokensByFeature: [],
        dailyCallsByStatus: [],
        byFeatureArea: [],
        byFeature: [],
        byUser: [],
        byModel: [],
      }),
    );
    expect(data.reliability).toEqual({
      statusByFeature: [],
      errors: [],
      latencyByFeature: [],
      missingTokenCalls: 0,
    });
    expect(orgIds.every((id) => id === ORG_ID)).toBe(true);
  });

  it('returns paginated records and filter options for SUPERADMIN', async () => {
    const records = await request(app.getHttpServer())
      .get('/llm-usage/records')
      .query({ ...range(), page: 1, limit: 25 })
      .set('x-test-user', 'super-admin')
      .expect(200);
    expect(records.body.data).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: 25,
    });

    const options = await request(app.getHttpServer())
      .get('/llm-usage/filter-options')
      .query(range())
      .set('x-test-user', 'super-admin')
      .expect(200);
    expect(options.body.data).toEqual({
      features: [],
      models: [],
      statuses: [],
      users: [],
    });
  });

  it('lets SUPERADMIN scope to another organization via orgId', async () => {
    await request(app.getHttpServer())
      .get('/llm-usage/dashboard')
      .query({ ...range(), orgId: OTHER_ORG_ID })
      .set('x-test-user', 'super-admin')
      .expect(200);
    expect(orgIds.length).toBeGreaterThan(0);
    expect(orgIds.every((id) => id === OTHER_ORG_ID)).toBe(true);
  });

  it('returns 400 for a range over 92 days', async () => {
    await request(app.getHttpServer())
      .get('/llm-usage/dashboard')
      .query({ startDate: isoDay(-120), endDate: isoDay(-1) })
      .set('x-test-user', 'super-admin')
      .expect(400);
  });

  it('returns 400 for an end date in the future', async () => {
    await request(app.getHttpServer())
      .get('/llm-usage/dashboard')
      .query({ startDate: isoDay(-3), endDate: isoDay(2) })
      .set('x-test-user', 'super-admin')
      .expect(400);
  });

  it('returns 400 for an unknown status filter', async () => {
    await request(app.getHttpServer())
      .get('/llm-usage/dashboard')
      .query({ ...range(), status: 'bogus' })
      .set('x-test-user', 'super-admin')
      .expect(400);
  });
});
