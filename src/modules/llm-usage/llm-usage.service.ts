import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { LlmUsageRecord } from '@modules/ai-assist/entities/llm-usage-record.entity';
import {
  AREA_ORDER,
  expandFeatureAreas,
  featureAreaOf,
  featureLabelOf,
  FEATURE_AREAS,
} from './llm-usage.constants';
import type {
  LlmUsageDashboard,
  LlmUsageFilterOptions,
  LlmUsageRecordRow,
  LlmUsageRecordsPage,
  LlmUsageSummaryRow,
} from './llm-usage.types';
import type {
  LlmUsageQueryDto,
  LlmUsageRecordsQueryDto,
} from './dto/llm-usage-query.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 92;
const DEFAULT_RANGE_DAYS = 7;
const MAX_PAGE_LIMIT = 100;

/** All known feature names, used for the `Other` (NOT IN ...) filter. */
const KNOWN_FEATURES: string[] = Object.values(FEATURE_AREAS).flat();

const USER_NAME_EXPR =
  "NULLIF(TRIM(CONCAT_WS(' ', usr.firstName, usr.lastName)), '')";
const DAY_EXPR = "to_char(u.requestedAt AT TIME ZONE 'UTC', 'YYYY-MM-DD')";

/** Raw aggregate row as returned by TypeORM (numbers arrive as strings). */
export interface RawSummaryRow {
  calls?: string | number | null;
  failures?: string | number | null;
  inputTokens?: string | number | null;
  outputTokens?: string | number | null;
  totalTokens?: string | number | null;
  avgLatencyMs?: string | number | null;
  p95LatencyMs?: string | number | null;
  estCost?: string | number | null;
  firstAt?: string | Date | null;
  lastAt?: string | Date | null;
  [key: string]: unknown;
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  const text = toText(value);
  return text || null;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseRangeBound(value: string): { date: Date; dateOnly: boolean } {
  const dateOnly = DATE_ONLY.test(value);
  const date = dateOnly ? new Date(`${value}T00:00:00.000Z`) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Invalid date: ${value}`);
  }
  return { date, dateOnly };
}

/**
 * Resolves the query date range to an end-exclusive `[start, end)` window.
 * `endDate` is a calendar day, so the exclusive end is the following day.
 * Defaults to the last 7 days (UTC). Throws when the range exceeds 92 days,
 * the end precedes the start, or the end date lies in the future.
 */
export function resolveRange(
  query: { startDate?: string; endDate?: string },
  now: Date = new Date(),
): {
  start: Date;
  end: Date;
} {
  let end: Date;
  if (query.endDate) {
    const parsed = parseRangeBound(query.endDate);
    // A date-only bound is the start of that UTC day, so today is allowed
    // and tomorrow (or later) is rejected.
    if (parsed.date.getTime() > now.getTime()) {
      throw new BadRequestException('endDate must not be in the future');
    }
    end = parsed.dateOnly
      ? new Date(parsed.date.getTime() + DAY_MS)
      : parsed.date;
  } else if (query.startDate) {
    end = new Date(
      parseRangeBound(query.startDate).date.getTime() +
        DEFAULT_RANGE_DAYS * DAY_MS,
    );
  } else {
    end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    );
  }

  const start = query.startDate
    ? parseRangeBound(query.startDate).date
    : new Date(end.getTime() - DEFAULT_RANGE_DAYS * DAY_MS);

  if (end.getTime() < start.getTime()) {
    throw new BadRequestException('endDate must not be before startDate');
  }
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new BadRequestException(
      `Date range must not exceed ${MAX_RANGE_DAYS} days`,
    );
  }
  return { start, end };
}

/** Converts a raw aggregate row into a typed summary row. */
export function toSummaryRow(raw: RawSummaryRow): LlmUsageSummaryRow {
  const calls = toNumber(raw.calls);
  const failures = toNumber(raw.failures);
  const totalTokens = toNumber(raw.totalTokens);
  return {
    calls,
    failures,
    failureRatePct: calls > 0 ? round((failures / calls) * 100, 1) : 0,
    inputTokens: toNumber(raw.inputTokens),
    outputTokens: toNumber(raw.outputTokens),
    totalTokens,
    avgTokensPerCall: calls > 0 ? round(totalTokens / calls, 0) : 0,
    avgLatencyMs: toNullableNumber(raw.avgLatencyMs),
    p95LatencyMs: toNullableNumber(raw.p95LatencyMs),
    estCost: toNullableNumber(raw.estCost),
    firstAt: toIso(raw.firstAt),
    lastAt: toIso(raw.lastAt),
  };
}

function emptyDashboard(): LlmUsageDashboard {
  return {
    kpis: toSummaryRow({}),
    dailyTokensByArea: [],
    dailyTokensByFeature: [],
    dailyCallsByStatus: [],
    byFeatureArea: [],
    byFeature: [],
    byUser: [],
    byModel: [],
    reliability: {
      statusByFeature: [],
      errors: [],
      latencyByFeature: [],
      missingTokenCalls: 0,
    },
  };
}

type FeatureFilter =
  | { kind: 'none' }
  | { kind: 'empty' }
  | { kind: 'features'; features: string[] }
  | { kind: 'other' }
  | { kind: 'mixed'; features: string[] };

function featureBelongsToSelectedAreas(
  feature: string,
  featureArea: string[],
  expandedKnown: string[],
): boolean {
  if (expandedKnown.includes(feature)) return true;
  if (featureArea.includes('Other') && !KNOWN_FEATURES.includes(feature)) {
    return true;
  }
  return false;
}

function resolveFeatureFilter(q: LlmUsageQueryDto): FeatureFilter {
  const explicit = q.feature ?? [];
  if (explicit.length && q.featureArea !== undefined) {
    const expanded = expandFeatureAreas(q.featureArea) ?? [];
    const intersection = explicit.filter((feature) =>
      featureBelongsToSelectedAreas(feature, q.featureArea!, expanded),
    );
    if (intersection.length === 0) return { kind: 'empty' };
    return { kind: 'features', features: intersection };
  }
  if (explicit.length) return { kind: 'features', features: explicit };
  if (q.featureArea === undefined) return { kind: 'none' };
  const includesOther = q.featureArea.includes('Other');
  const expanded = expandFeatureAreas(q.featureArea) ?? [];
  if (includesOther) {
    return expanded.length
      ? { kind: 'mixed', features: expanded }
      : { kind: 'other' };
  }
  return expanded.length
    ? { kind: 'features', features: expanded }
    : { kind: 'empty' };
}

const SUMMARY_COLUMNS: [string, string][] = [
  ['COUNT(u.id)', 'calls'],
  [
    "COALESCE(SUM(CASE WHEN u.requestStatus <> 'success' THEN 1 ELSE 0 END), 0)",
    'failures',
  ],
  ['COALESCE(SUM(u.inputTokens), 0)', 'inputTokens'],
  ['COALESCE(SUM(u.outputTokens), 0)', 'outputTokens'],
  ['COALESCE(SUM(u.totalTokens), 0)', 'totalTokens'],
  ['AVG(u.durationMs)', 'avgLatencyMs'],
  [
    'percentile_cont(0.95) WITHIN GROUP (ORDER BY u.durationMs)',
    'p95LatencyMs',
  ],
  ['SUM(u.estimatedTotalCost)', 'estCost'],
  ['MIN(u.requestedAt)', 'firstAt'],
  ['MAX(u.requestedAt)', 'lastAt'],
];

@Injectable()
export class LlmUsageService {
  constructor(
    @InjectRepository(LlmUsageRecord)
    private readonly repo: Repository<LlmUsageRecord>,
  ) {}

  /** Org + date-range scoped builder; every other filter layers on top. */
  private rangeQuery(
    orgId: string,
    q: LlmUsageQueryDto,
  ): SelectQueryBuilder<LlmUsageRecord> {
    const { start, end } = resolveRange(q);
    return this.repo
      .createQueryBuilder('u')
      .where('u.orgId = :orgId', { orgId })
      .andWhere('u.requestedAt >= :start AND u.requestedAt < :end', {
        start,
        end,
      });
  }

  /**
   * Base builder with all dashboard filters bound as parameters.
   * Returns `null` when the feature-area expansion matches nothing
   * (`IN ()` is invalid SQL), signalling an empty result without querying.
   */
  private baseQuery(
    orgId: string,
    q: LlmUsageQueryDto,
  ): SelectQueryBuilder<LlmUsageRecord> | null {
    const filter = resolveFeatureFilter(q);
    if (filter.kind === 'empty') return null;

    const qb = this.rangeQuery(orgId, q);
    if (filter.kind === 'features') {
      qb.andWhere('u.feature IN (:...features)', {
        features: filter.features,
      });
    } else if (filter.kind === 'other') {
      qb.andWhere('u.feature NOT IN (:...knownFeatures)', {
        knownFeatures: KNOWN_FEATURES,
      });
    } else if (filter.kind === 'mixed') {
      const features = filter.features;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('u.feature IN (:...features)', { features })
            .orWhere('u.feature NOT IN (:...knownFeatures)', {
              knownFeatures: KNOWN_FEATURES,
            });
        }),
      );
    }
    if (q.model?.length) {
      qb.andWhere('u.modelId IN (:...models)', { models: q.model });
    }
    if (q.status?.length) {
      qb.andWhere('u.requestStatus IN (:...statuses)', {
        statuses: q.status,
      });
    }
    if (q.userId?.length) {
      qb.andWhere('u.callerUserId IN (:...userIds)', { userIds: q.userId });
    }
    return qb;
  }

  private applySummary(
    qb: SelectQueryBuilder<LlmUsageRecord>,
    leading: [string, string][] = [],
    extra: [string, string][] = [],
  ): SelectQueryBuilder<LlmUsageRecord> {
    const columns = [...leading, ...SUMMARY_COLUMNS, ...extra];
    columns.forEach(([expr, alias], index) => {
      if (index === 0) qb.select(expr, alias);
      else qb.addSelect(expr, alias);
    });
    return qb;
  }

  async getDashboard(
    orgId: string,
    query: LlmUsageQueryDto,
  ): Promise<LlmUsageDashboard> {
    resolveRange(query);
    if (resolveFeatureFilter(query).kind === 'empty') return emptyDashboard();

    const kpiQb = this.baseQuery(orgId, query);
    if (!kpiQb) return emptyDashboard();
    const kpis = toSummaryRow(
      (await this.applySummary(kpiQb).getRawOne<RawSummaryRow>()) ?? {},
    );

    const byFeatureRaw =
      (await this.applySummary(this.baseQuery(orgId, query)!, [
        ['u.feature', 'feature'],
      ])
        .groupBy('u.feature')
        .orderBy('SUM(u.totalTokens)', 'DESC')
        .getRawMany<RawSummaryRow>()) ?? [];
    const byFeature = byFeatureRaw.map((raw) => ({
      ...toSummaryRow(raw),
      feature: toText(raw.feature),
      featureLabel: featureLabelOf(toText(raw.feature)),
      featureArea: featureAreaOf(toText(raw.feature)),
    }));

    const dailyRaw =
      (await this.baseQuery(orgId, query)!
        .select(DAY_EXPR, 'day')
        .addSelect('u.feature', 'feature')
        .addSelect('COALESCE(SUM(u.totalTokens), 0)', 'totalTokens')
        .groupBy(DAY_EXPR)
        .addGroupBy('u.feature')
        .orderBy(DAY_EXPR, 'ASC')
        .getRawMany<{
          day: string;
          feature: string;
          totalTokens: string | number;
        }>()) ?? [];

    const dailyTokensByFeatureMap = new Map<
      string,
      { day: string; featureArea: string; totalTokens: number }
    >();
    const dailyTokensByAreaMap = new Map<
      string,
      { day: string; featureArea: string; totalTokens: number }
    >();
    for (const raw of dailyRaw) {
      const day = toText(raw.day);
      const tokens = toNumber(raw.totalTokens);
      const featureKey = `${day}|${featureLabelOf(raw.feature)}`;
      const featurePoint = dailyTokensByFeatureMap.get(featureKey) ?? {
        day,
        featureArea: featureLabelOf(raw.feature),
        totalTokens: 0,
      };
      featurePoint.totalTokens += tokens;
      dailyTokensByFeatureMap.set(featureKey, featurePoint);

      const area = featureAreaOf(raw.feature);
      const areaKey = `${day}|${area}`;
      const areaPoint = dailyTokensByAreaMap.get(areaKey) ?? {
        day,
        featureArea: area,
        totalTokens: 0,
      };
      areaPoint.totalTokens += tokens;
      dailyTokensByAreaMap.set(areaKey, areaPoint);
    }
    const byDayThenName = (
      a: { day: string; featureArea: string },
      b: { day: string; featureArea: string },
    ) =>
      a.day.localeCompare(b.day) || a.featureArea.localeCompare(b.featureArea);
    const dailyTokensByFeature = [...dailyTokensByFeatureMap.values()].sort(
      byDayThenName,
    );
    const dailyTokensByArea = [...dailyTokensByAreaMap.values()].sort(
      byDayThenName,
    );

    const dailyCallsByStatus = (
      (await this.baseQuery(orgId, query)!
        .select(DAY_EXPR, 'day')
        .addSelect('u.requestStatus', 'status')
        .addSelect('COUNT(u.id)', 'calls')
        .groupBy(DAY_EXPR)
        .addGroupBy('u.requestStatus')
        .orderBy(DAY_EXPR, 'ASC')
        .getRawMany<{
          day: string;
          status: string;
          calls: string | number;
        }>()) ?? []
    ).map((raw) => ({
      day: toText(raw.day),
      status: toText(raw.status),
      calls: toNumber(raw.calls),
    }));

    const byUserRaw =
      (await this.applySummary(
        this.baseQuery(orgId, query)!.leftJoin('u.callerUser', 'usr'),
        [
          ['u.callerUserId', 'userId'],
          [USER_NAME_EXPR, 'userLabel'],
        ],
      )
        .groupBy('u.callerUserId')
        .addGroupBy(USER_NAME_EXPR)
        .orderBy('SUM(u.totalTokens)', 'DESC')
        .getRawMany<RawSummaryRow>()) ?? [];
    const byUser = byUserRaw.map((raw) => {
      const userId =
        raw.userId === null || raw.userId === undefined
          ? null
          : toText(raw.userId);
      const name =
        typeof raw.userLabel === 'string' ? raw.userLabel.trim() : '';
      return {
        ...toSummaryRow(raw),
        userId,
        userLabel: name || userId || '(unknown)',
      };
    });

    const byModelRaw =
      (await this.applySummary(
        this.baseQuery(orgId, query)!,
        [
          ['u.provider', 'provider'],
          ['u.modelId', 'modelId'],
        ],
        [
          ['COALESCE(SUM(u.cacheReadInputTokens), 0)', 'cacheReadTokens'],
          ['COALESCE(SUM(u.cacheWriteInputTokens), 0)', 'cacheWriteTokens'],
          [
            'COALESCE(SUM(CASE WHEN u.estimatedTotalCost IS NOT NULL THEN 1 ELSE 0 END), 0)',
            'pricedCalls',
          ],
        ],
      )
        .groupBy('u.provider')
        .addGroupBy('u.modelId')
        .orderBy('SUM(u.totalTokens)', 'DESC')
        .getRawMany<RawSummaryRow>()) ?? [];
    const byModel = byModelRaw.map((raw) => {
      const summary = toSummaryRow(raw);
      const pricedCalls = toNumber(raw.pricedCalls);
      return {
        ...summary,
        provider: toText(raw.provider),
        modelId: toText(raw.modelId),
        cacheReadTokens: toNumber(raw.cacheReadTokens),
        cacheWriteTokens: toNumber(raw.cacheWriteTokens),
        pricedCallsPct:
          summary.calls > 0 ? round((pricedCalls / summary.calls) * 100, 1) : 0,
      };
    });

    const statusByFeature = (
      (await this.baseQuery(orgId, query)!
        .select('u.feature', 'feature')
        .addSelect('u.requestStatus', 'status')
        .addSelect('COUNT(u.id)', 'calls')
        .groupBy('u.feature')
        .addGroupBy('u.requestStatus')
        .getRawMany<{
          feature: string;
          status: string;
          calls: string | number;
        }>()) ?? []
    ).map((raw) => ({
      featureLabel: featureLabelOf(toText(raw.feature)),
      status: toText(raw.status),
      calls: toNumber(raw.calls),
    }));

    const errors = (
      (await this.baseQuery(orgId, query)!
        .andWhere('u.errorCategory IS NOT NULL')
        .select('u.feature', 'feature')
        .addSelect('u.errorCategory', 'errorCategory')
        .addSelect('COUNT(u.id)', 'count')
        .groupBy('u.feature')
        .addGroupBy('u.errorCategory')
        .orderBy('COUNT(u.id)', 'DESC')
        .getRawMany<{
          feature: string;
          errorCategory: string;
          count: string | number;
        }>()) ?? []
    ).map((raw) => ({
      featureLabel: featureLabelOf(toText(raw.feature)),
      errorCategory: toText(raw.errorCategory),
      count: toNumber(raw.count),
    }));

    const latencyByFeature = (
      (await this.baseQuery(orgId, query)!
        .select('u.feature', 'feature')
        .addSelect(
          'percentile_cont(0.5) WITHIN GROUP (ORDER BY u.durationMs)',
          'p50',
        )
        .addSelect(
          'percentile_cont(0.9) WITHIN GROUP (ORDER BY u.durationMs)',
          'p90',
        )
        .addSelect(
          'percentile_cont(0.95) WITHIN GROUP (ORDER BY u.durationMs)',
          'p95',
        )
        .addSelect(
          'percentile_cont(0.99) WITHIN GROUP (ORDER BY u.durationMs)',
          'p99',
        )
        .groupBy('u.feature')
        .getRawMany<Record<string, unknown>>()) ?? []
    ).map((raw) => ({
      featureLabel: featureLabelOf(toText(raw.feature)),
      p50: toNullableNumber(raw.p50),
      p90: toNullableNumber(raw.p90),
      p95: toNullableNumber(raw.p95),
      p99: toNullableNumber(raw.p99),
    }));

    const missingRaw =
      (await this.baseQuery(orgId, query)!
        .andWhere('u.totalTokens IS NULL')
        .select('COUNT(u.id)', 'calls')
        .getRawOne<{ calls?: string | number }>()) ?? {};
    const missingTokenCalls = toNumber(missingRaw.calls);

    return {
      kpis,
      dailyTokensByArea,
      dailyTokensByFeature,
      dailyCallsByStatus,
      byFeatureArea: this.aggregateByFeatureArea(byFeatureRaw),
      byFeature,
      byUser,
      byModel,
      reliability: {
        statusByFeature,
        errors,
        latencyByFeature,
        missingTokenCalls,
      },
    };
  }

  /**
   * Re-aggregates per-feature rows into feature areas. Sums and derived
   * rates are exact; avg/p95 latency are call-weighted combinations of the
   * per-feature values (percentiles cannot be combined exactly in JS).
   */
  private aggregateByFeatureArea(
    byFeatureRaw: RawSummaryRow[],
  ): LlmUsageDashboard['byFeatureArea'] {
    interface Acc {
      calls: number;
      failures: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      estCost: number | null;
      latencyWeighted: number;
      latencyWeight: number;
      p95Weighted: number;
      p95Weight: number;
      firstAt: string | null;
      lastAt: string | null;
    }
    const areas = new Map<string, Acc>();
    for (const raw of byFeatureRaw) {
      const area = featureAreaOf(toText(raw.feature));
      const acc: Acc = areas.get(area) ?? {
        calls: 0,
        failures: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estCost: null,
        latencyWeighted: 0,
        latencyWeight: 0,
        p95Weighted: 0,
        p95Weight: 0,
        firstAt: null,
        lastAt: null,
      };
      const calls = toNumber(raw.calls);
      acc.calls += calls;
      acc.failures += toNumber(raw.failures);
      acc.inputTokens += toNumber(raw.inputTokens);
      acc.outputTokens += toNumber(raw.outputTokens);
      acc.totalTokens += toNumber(raw.totalTokens);
      const cost = toNullableNumber(raw.estCost);
      if (cost !== null) acc.estCost = (acc.estCost ?? 0) + cost;
      const avgLatency = toNullableNumber(raw.avgLatencyMs);
      if (avgLatency !== null) {
        acc.latencyWeighted += avgLatency * calls;
        acc.latencyWeight += calls;
      }
      const p95 = toNullableNumber(raw.p95LatencyMs);
      if (p95 !== null) {
        acc.p95Weighted += p95 * calls;
        acc.p95Weight += calls;
      }
      const firstAt = toIso(raw.firstAt);
      if (firstAt && (!acc.firstAt || firstAt < acc.firstAt)) {
        acc.firstAt = firstAt;
      }
      const lastAt = toIso(raw.lastAt);
      if (lastAt && (!acc.lastAt || lastAt > acc.lastAt)) {
        acc.lastAt = lastAt;
      }
      areas.set(area, acc);
    }
    return [...areas.entries()]
      .map(([featureArea, acc]) => ({
        ...toSummaryRow({
          calls: acc.calls,
          failures: acc.failures,
          inputTokens: acc.inputTokens,
          outputTokens: acc.outputTokens,
          totalTokens: acc.totalTokens,
          avgLatencyMs:
            acc.latencyWeight > 0
              ? acc.latencyWeighted / acc.latencyWeight
              : null,
          p95LatencyMs:
            acc.p95Weight > 0 ? acc.p95Weighted / acc.p95Weight : null,
          estCost: acc.estCost !== null ? round(acc.estCost, 8) : null,
          firstAt: acc.firstAt,
          lastAt: acc.lastAt,
        }),
        featureArea,
      }))
      .sort(
        (a, b) =>
          b.totalTokens - a.totalTokens ||
          AREA_ORDER.indexOf(a.featureArea) - AREA_ORDER.indexOf(b.featureArea),
      );
  }

  async getRecords(
    orgId: string,
    query: LlmUsageRecordsQueryDto,
  ): Promise<LlmUsageRecordsPage> {
    const page = Math.max(1, Math.floor(toNumber(query.page) || 1));
    const limit = Math.min(
      MAX_PAGE_LIMIT,
      Math.max(1, Math.floor(toNumber(query.limit) || 50)),
    );
    resolveRange(query);
    if (resolveFeatureFilter(query).kind === 'empty') {
      return { items: [], total: 0, page, limit };
    }
    const qb = this.baseQuery(orgId, query);
    if (!qb) return { items: [], total: 0, page, limit };

    const [entities, total] = await qb
      .leftJoinAndSelect('u.callerUser', 'usr')
      .orderBy('u.requestedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items: entities.map((entity) => this.toRecordRow(entity)),
      total,
      page,
      limit,
    };
  }

  private toRecordRow(entity: LlmUsageRecord): LlmUsageRecordRow {
    const name = entity.callerUser
      ? `${entity.callerUser.firstName ?? ''} ${entity.callerUser.lastName ?? ''}`.trim()
      : '';
    return {
      id: entity.id,
      requestedAt: toIso(entity.requestedAt) ?? '',
      feature: entity.feature,
      featureLabel: featureLabelOf(entity.feature),
      featureArea: featureAreaOf(entity.feature),
      provider: entity.provider,
      modelId: entity.modelId,
      requestStatus: entity.requestStatus,
      durationMs: entity.durationMs,
      inputTokens: entity.inputTokens,
      outputTokens: entity.outputTokens,
      totalTokens: entity.totalTokens,
      estimatedInputCost: toNullableNumber(entity.estimatedInputCost),
      estimatedOutputCost: toNullableNumber(entity.estimatedOutputCost),
      estimatedTotalCost: toNullableNumber(entity.estimatedTotalCost),
      errorCategory: entity.errorCategory,
      correlationId: entity.correlationId,
      callerUserId: entity.callerUserId,
      userLabel: name || entity.callerUserId || '(unknown)',
    };
  }

  async getFilterOptions(
    orgId: string,
    query: LlmUsageQueryDto,
  ): Promise<LlmUsageFilterOptions> {
    const featuresRaw =
      (await this.rangeQuery(orgId, query)
        .select('u.feature', 'feature')
        .groupBy('u.feature')
        .orderBy('u.feature', 'ASC')
        .getRawMany<{ feature: string }>()) ?? [];
    const modelsRaw =
      (await this.rangeQuery(orgId, query)
        .select('u.modelId', 'modelId')
        .groupBy('u.modelId')
        .orderBy('u.modelId', 'ASC')
        .getRawMany<{ modelId: string }>()) ?? [];
    const statusesRaw =
      (await this.rangeQuery(orgId, query)
        .select('u.requestStatus', 'status')
        .groupBy('u.requestStatus')
        .orderBy('u.requestStatus', 'ASC')
        .getRawMany<{ status: string }>()) ?? [];
    const usersRaw =
      (await this.rangeQuery(orgId, query)
        .leftJoin('u.callerUser', 'usr')
        .select('u.callerUserId', 'userId')
        .addSelect(USER_NAME_EXPR, 'userLabel')
        .andWhere('u.callerUserId IS NOT NULL')
        .groupBy('u.callerUserId')
        .addGroupBy(USER_NAME_EXPR)
        .orderBy(USER_NAME_EXPR, 'ASC')
        .getRawMany<{ userId: string | null; userLabel: string | null }>()) ??
      [];

    return {
      features: featuresRaw.map((r) => String(r.feature)),
      models: modelsRaw.map((r) => String(r.modelId)),
      statuses: statusesRaw.map((r) => String(r.status)),
      users: usersRaw
        .filter((r) => r.userId)
        .map((r) => ({
          id: String(r.userId),
          label: (r.userLabel ?? '').trim() || String(r.userId),
        })),
    };
  }
}
