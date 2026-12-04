import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { Roles, UserStatus } from '@common/constants';
import { MailService } from '@shared/mail/mail.service';
import {
  AI_AUDIT_CATEGORIES,
  AI_AUDIT_CATEGORY_CONFIG,
  AI_AUDIT_STALE_RUN_MS,
  AiAuditCategory,
  AiAuditPeriodType,
  AiAuditRunStatus,
  AiAuditTrigger,
} from './ai-audit.constants';
import { AiAuditCollector } from './ai-audit.collector';
import {
  type AiAuditCounts,
  buildAuditFindings,
  computeAuditMetrics,
  computeAuditTrend,
  safeRatio,
} from './ai-audit.metrics';
import {
  type AiAuditPeriod,
  formatAuditDate,
  parseAuditDate,
  periodContaining,
  precedingPeriod,
  previousCompletedPeriod,
} from './ai-audit.period';
import {
  AiAuditTrendQueryDto,
  ListAiAuditRunsDto,
  TriggerAiAuditDto,
} from './dto/ai-audit.dto';
import { AiAuditResult } from './entities/ai-audit-result.entity';
import {
  AiAuditRun,
  type AiAuditRunSummary,
} from './entities/ai-audit-run.entity';

const PG_UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  const record = error as { code?: string; driverError?: { code?: string } };
  return (
    record?.code === PG_UNIQUE_VIOLATION ||
    record?.driverError?.code === PG_UNIQUE_VIOLATION
  );
}

export interface RunAuditOptions {
  trigger: AiAuditTrigger;
  triggeredByUserId?: string | null;
  /** Re-audit a period that already completed. */
  force?: boolean;
}

export interface RunAuditOutcome {
  run: AiAuditRun;
  /** False when an existing run was returned instead of auditing again. */
  executed: boolean;
}

/** Overall summary across every human-reviewed category. */
export function summarizeAuditResults(
  results: Array<
    Pick<
      AiAuditResult,
      | 'category'
      | 'totalDecisions'
      | 'reviewed'
      | 'pending'
      | 'truePositives'
      | 'falsePositives'
      | 'trueNegatives'
      | 'falseNegatives'
      | 'errors'
      | 'findings'
    >
  >,
  previousOverallAccuracy: number | null,
): AiAuditRunSummary {
  const summary: AiAuditRunSummary = {
    totalDecisions: 0,
    reviewed: 0,
    pending: 0,
    truePositives: 0,
    falsePositives: 0,
    trueNegatives: 0,
    falseNegatives: 0,
    errors: 0,
    overallAccuracy: null,
    previousOverallAccuracy,
    accuracyDelta: null,
    findingCount: 0,
    warningCount: 0,
    criticalCount: 0,
  };

  for (const result of results) {
    summary.totalDecisions += result.totalDecisions;
    summary.errors += result.errors;
    const findings = result.findings ?? [];
    summary.findingCount += findings.length;
    summary.warningCount += findings.filter(
      (f) => f.severity === 'WARNING',
    ).length;
    summary.criticalCount += findings.filter(
      (f) => f.severity === 'CRITICAL',
    ).length;

    if (!AI_AUDIT_CATEGORY_CONFIG[result.category]?.humanReviewed) continue;
    summary.reviewed += result.reviewed;
    summary.pending += result.pending;
    summary.truePositives += result.truePositives;
    summary.falsePositives += result.falsePositives;
    summary.trueNegatives += result.trueNegatives;
    summary.falseNegatives += result.falseNegatives;
  }

  summary.overallAccuracy = safeRatio(
    summary.truePositives + summary.trueNegatives,
    summary.truePositives +
      summary.trueNegatives +
      summary.falsePositives +
      summary.falseNegatives,
  );
  summary.accuracyDelta = computeAuditTrend(
    summary.overallAccuracy,
    previousOverallAccuracy,
  ).accuracyDelta;
  return summary;
}

@Injectable()
export class AiAuditService {
  constructor(
    @InjectRepository(AiAuditRun)
    private readonly runRepository: Repository<AiAuditRun>,
    @InjectRepository(AiAuditResult)
    private readonly resultRepository: Repository<AiAuditResult>,
    private readonly collector: AiAuditCollector,
    private readonly mailService: MailService,
    private readonly logger: AppLogger,
    private readonly dataSource: DataSource,
  ) {}

  /** Audits the last completed period for every active organization. */
  async runScheduledAudits(periodType: AiAuditPeriodType): Promise<void> {
    const period = previousCompletedPeriod(periodType, new Date());
    const orgs = (await this.dataSource.query(
      `SELECT id FROM organizations WHERE deleted_at IS NULL`,
    )) as Array<{ id: string }>;

    this.logger.log(
      `AI audit (${periodType}) starting for ${orgs.length} organization(s): ${formatAuditDate(period.start)} to ${formatAuditDate(period.end)}`,
    );

    for (const org of orgs) {
      try {
        await this.runAudit(org.id, period, {
          trigger: AiAuditTrigger.SCHEDULED,
        });
      } catch (error) {
        // runAudit records its own failures; this only catches the unexpected.
        this.logger.error(
          `AI audit (${periodType}) crashed for org ${org.id}`,
          error,
        );
      }
    }
  }

  async triggerManualAudit(
    orgId: string,
    userId: string | null,
    dto: TriggerAiAuditDto,
  ): Promise<RunAuditOutcome> {
    let period: AiAuditPeriod;
    if (dto.periodDate) {
      const date = parseAuditDate(dto.periodDate);
      if (!date) throw new BadRequestException('Invalid periodDate');
      period = periodContaining(dto.periodType, date);
      if (period.end.getTime() > Date.now()) {
        throw new ConflictException(
          'This period has not finished yet; audit a completed period.',
        );
      }
    } else {
      period = previousCompletedPeriod(dto.periodType, new Date());
    }

    return await this.runAudit(orgId, period, {
      trigger: AiAuditTrigger.MANUAL,
      triggeredByUserId: userId,
      force: dto.force === true,
    });
  }

  /**
   * Audits one organization for one period, at most once: a completed run is
   * returned as-is unless `force`, a run in progress is left alone, and a
   * failed (or crashed) run is retried in place.
   */
  async runAudit(
    orgId: string,
    period: AiAuditPeriod,
    options: RunAuditOptions,
  ): Promise<RunAuditOutcome> {
    const claimed = await this.claimRun(orgId, period, options);
    if (!claimed.executed) return claimed;

    const run = claimed.run;
    try {
      const counts = await this.collector.collect(orgId, period);
      const previous = await this.findPreviousCompletedRun(orgId, period);
      const previousByCategory = new Map<AiAuditCategory, number | null>();
      for (const result of previous?.results ?? []) {
        previousByCategory.set(result.category, result.accuracy);
      }

      const results = AI_AUDIT_CATEGORIES.map((category) =>
        this.buildResult(
          run,
          category,
          counts[category],
          previousByCategory.get(category),
        ),
      );

      await this.resultRepository.delete({ runId: run.id });
      const saved = await this.resultRepository.save(results);

      run.summary = summarizeAuditResults(
        saved,
        previous?.summary?.overallAccuracy ?? null,
      );
      run.status = AiAuditRunStatus.COMPLETED;
      run.completedAt = new Date();
      run.errorMessage = null;
      await this.runRepository.save(run);
      run.results = saved;

      this.logger.log(
        `AI audit ${run.periodType} ${formatAuditDate(period.start)} completed for org ${orgId}: overall accuracy ${run.summary.overallAccuracy ?? 'n/a'}`,
      );

      await this.sendSummaryEmail(run);
      return { run, executed: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`AI audit failed for org ${orgId}`, error);
      run.status = AiAuditRunStatus.FAILED;
      run.completedAt = new Date();
      run.errorMessage = message.slice(0, 2000);
      try {
        await this.runRepository.save(run);
      } catch (saveError) {
        this.logger.error('Could not mark AI audit run as failed', saveError);
      }
      return { run, executed: true };
    }
  }

  private async claimRun(
    orgId: string,
    period: AiAuditPeriod,
    options: RunAuditOptions,
  ): Promise<RunAuditOutcome> {
    const existing = await this.runRepository.findOne({
      where: {
        orgId,
        periodType: period.periodType,
        periodStart: period.start,
      },
    });

    if (existing) {
      if (existing.status === AiAuditRunStatus.RUNNING) {
        const startedAt = existing.startedAt ?? existing.createdAt;
        const stale =
          !startedAt ||
          Date.now() - new Date(startedAt).getTime() > AI_AUDIT_STALE_RUN_MS;
        if (!stale) return { run: existing, executed: false };
      } else if (
        existing.status === AiAuditRunStatus.COMPLETED &&
        !options.force
      ) {
        return { run: existing, executed: false };
      }

      existing.status = AiAuditRunStatus.RUNNING;
      existing.trigger = options.trigger;
      existing.triggeredByUserId = options.triggeredByUserId ?? null;
      existing.attempts = (existing.attempts ?? 0) + 1;
      existing.startedAt = new Date();
      existing.completedAt = null;
      existing.errorMessage = null;
      existing.periodEnd = period.end;
      return { run: await this.runRepository.save(existing), executed: true };
    }

    try {
      const run = await this.runRepository.save(
        this.runRepository.create({
          orgId,
          periodType: period.periodType,
          periodStart: period.start,
          periodEnd: period.end,
          status: AiAuditRunStatus.RUNNING,
          trigger: options.trigger,
          triggeredByUserId: options.triggeredByUserId ?? null,
          attempts: 1,
          startedAt: new Date(),
        }),
      );
      return { run, executed: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Another instance claimed the same period first.
      const winner = await this.runRepository.findOne({
        where: {
          orgId,
          periodType: period.periodType,
          periodStart: period.start,
        },
      });
      if (!winner) throw error;
      return { run: winner, executed: false };
    }
  }

  private findPreviousCompletedRun(orgId: string, period: AiAuditPeriod) {
    const previous = precedingPeriod(period);
    return this.runRepository.findOne({
      where: {
        orgId,
        periodType: period.periodType,
        periodStart: previous.start,
        status: AiAuditRunStatus.COMPLETED,
      },
      relations: ['results'],
    });
  }

  private buildResult(
    run: AiAuditRun,
    category: AiAuditCategory,
    counts: AiAuditCounts,
    previousAccuracy: number | null | undefined,
  ): AiAuditResult {
    const metrics = computeAuditMetrics(category, counts);
    const trend = computeAuditTrend(metrics.accuracy, previousAccuracy);
    const findings = buildAuditFindings(category, counts, metrics, trend);
    return this.resultRepository.create({
      runId: run.id,
      orgId: run.orgId,
      category,
      ...counts,
      ...metrics,
      ...trend,
      findings,
    });
  }

  async listRuns(orgId: string, dto: ListAiAuditRunsDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const qb = this.runRepository
      .createQueryBuilder('run')
      .where('run.org_id = :orgId', { orgId });

    if (dto.periodType) {
      qb.andWhere('run.period_type = :periodType', {
        periodType: dto.periodType,
      });
    }
    if (dto.status) {
      qb.andWhere('run.status = :status', { status: dto.status });
    }
    const from = dto.from ? parseAuditDate(dto.from) : null;
    if (from) qb.andWhere('run.period_start >= :from', { from });
    const to = dto.to ? parseAuditDate(dto.to) : null;
    if (to) qb.andWhere('run.period_start < :to', { to });

    const [items, total] = await qb
      .orderBy('run.period_start', 'DESC')
      .addOrderBy('run.period_type', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items, total, page, limit };
  }

  async getRun(orgId: string, id: string) {
    const run = await this.runRepository.findOne({
      where: { id, orgId },
      relations: ['results'],
    });
    if (!run) throw new NotFoundException('Audit run not found');
    run.results = [...(run.results ?? [])].sort(
      (a, b) =>
        AI_AUDIT_CATEGORIES.indexOf(a.category) -
        AI_AUDIT_CATEGORIES.indexOf(b.category),
    );
    return run;
  }

  /** Accuracy over the most recent completed runs, oldest first. */
  async getTrend(orgId: string, dto: AiAuditTrendQueryDto) {
    const periodType = dto.periodType ?? AiAuditPeriodType.WEEKLY;
    const runs = await this.runRepository.find({
      where: { orgId, periodType, status: AiAuditRunStatus.COMPLETED },
      relations: ['results'],
      order: { periodStart: 'DESC' },
      take: dto.limit ?? 12,
    });

    return runs.reverse().map((run) => {
      const result = dto.category
        ? run.results?.find((r) => r.category === dto.category)
        : undefined;
      return {
        runId: run.id,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
        accuracy: dto.category
          ? (result?.accuracy ?? null)
          : (run.summary?.overallAccuracy ?? null),
        precision: result?.precision ?? null,
        recall: result?.recall ?? null,
        falsePositives: dto.category
          ? (result?.falsePositives ?? 0)
          : (run.summary?.falsePositives ?? 0),
        falseNegatives: dto.category
          ? (result?.falseNegatives ?? 0)
          : (run.summary?.falseNegatives ?? 0),
        reviewed: dto.category
          ? (result?.reviewed ?? 0)
          : (run.summary?.reviewed ?? 0),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Summary email (optional; skipped when SMTP is not configured)
  // ---------------------------------------------------------------------------

  private smtpConfigured(): boolean {
    return Boolean(process.env.SMTP_HOST?.trim());
  }

  private async resolveRecipients(orgId: string): Promise<string[]> {
    const configured = (process.env.AI_AUDIT_REPORT_RECIPIENTS ?? '')
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean);
    if (configured.length > 0) return [...new Set(configured)];

    const rows = (await this.dataSource.query(
      `SELECT DISTINCT u.email
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN org_users ou ON ou.user_id = u.id
        WHERE ou.org_id = $1
          AND r.slug = $2
          AND u.status = $3
          AND u.deleted_at IS NULL
          AND u.email IS NOT NULL`,
      [orgId, Roles.ADMIN, UserStatus.ACTIVE],
    )) as Array<{ email: string }>;
    return rows.map((row) => row.email).filter(Boolean);
  }

  private async sendSummaryEmail(run: AiAuditRun): Promise<void> {
    if (process.env.AI_AUDIT_EMAIL_ENABLED?.trim().toLowerCase() === 'false') {
      return;
    }
    if (!this.smtpConfigured()) {
      this.logger.log('AI audit summary email skipped: SMTP not configured');
      return;
    }
    if (!run.summary || run.summary.totalDecisions === 0) return;

    try {
      const recipients = await this.resolveRecipients(run.orgId);
      if (recipients.length === 0) return;

      const { subject, html, text } = buildAuditEmail(run);
      let sent = 0;
      for (const to of recipients) {
        try {
          await this.mailService.sendRawMail({ to, subject, html, text });
          sent += 1;
        } catch (error) {
          this.logger.warn(
            `AI audit summary email to a recipient failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      run.summary = { ...run.summary, emailedTo: sent };
      await this.runRepository.update(run.id, { summary: run.summary });
    } catch (error) {
      this.logger.error('AI audit summary email failed', error);
    }
  }
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatPct = (value: number | null | undefined) =>
  value === null || value === undefined
    ? 'n/a'
    : `${Math.round(value * 1000) / 10}%`;

/** PHI-free: only counts and rates, never suggestion text. */
export function buildAuditEmail(run: AiAuditRun): {
  subject: string;
  html: string;
  text: string;
} {
  const label =
    run.periodType === AiAuditPeriodType.MONTHLY ? 'Monthly' : 'Weekly';
  const endInclusive = new Date(run.periodEnd);
  endInclusive.setDate(endInclusive.getDate() - 1);
  const range = `${formatAuditDate(new Date(run.periodStart))} to ${formatAuditDate(endInclusive)}`;
  const summary = run.summary;
  const results = run.results ?? [];

  const lines = [
    `${label} AI accuracy audit for ${range}`,
    '',
    `Overall accuracy: ${formatPct(summary?.overallAccuracy)}` +
      (summary?.accuracyDelta !== null && summary?.accuracyDelta !== undefined
        ? ` (${summary.accuracyDelta >= 0 ? '+' : ''}${formatPct(summary.accuracyDelta)} vs previous)`
        : ''),
    `AI decisions: ${summary?.totalDecisions ?? 0}, reviewed: ${summary?.reviewed ?? 0}, pending: ${summary?.pending ?? 0}`,
    `False positives: ${summary?.falsePositives ?? 0}, false negatives: ${summary?.falseNegatives ?? 0}`,
    '',
  ];
  for (const result of results) {
    const config = AI_AUDIT_CATEGORY_CONFIG[result.category];
    lines.push(
      `${config.label}: ${result.totalDecisions} decision(s), accuracy ${formatPct(result.accuracy)}, FP ${result.falsePositives}, FN ${result.falseNegatives}, errors ${result.errors}`,
    );
    for (const finding of result.findings ?? []) {
      if (finding.severity !== 'INFO') {
        lines.push(`  - [${finding.severity}] ${finding.message}`);
      }
    }
  }

  const rows = results
    .map((result) => {
      const config = AI_AUDIT_CATEGORY_CONFIG[result.category];
      return `<tr><td>${escapeHtml(config.label)}</td><td>${result.totalDecisions}</td><td>${result.reviewed}</td><td>${formatPct(result.accuracy)}</td><td>${result.falsePositives}</td><td>${result.falseNegatives}</td><td>${result.errors}</td></tr>`;
    })
    .join('');
  const findings = results
    .flatMap((result) => result.findings ?? [])
    .filter((finding) => finding.severity !== 'INFO')
    .map(
      (finding) =>
        `<li><strong>${finding.severity}</strong> ${escapeHtml(finding.message)}</li>`,
    )
    .join('');

  const html = [
    `<h2>${label} AI accuracy audit</h2>`,
    `<p>${escapeHtml(range)}</p>`,
    `<p>Overall accuracy: <strong>${formatPct(summary?.overallAccuracy)}</strong></p>`,
    '<table border="1" cellpadding="4" cellspacing="0">',
    '<tr><th>Category</th><th>Decisions</th><th>Reviewed</th><th>Accuracy</th><th>False positives</th><th>False negatives</th><th>Errors</th></tr>',
    rows,
    '</table>',
    findings ? `<h3>Areas to improve</h3><ul>${findings}</ul>` : '',
  ].join('');

  return {
    subject: `${label} AI accuracy audit: ${range}`,
    html,
    text: lines.join('\n'),
  };
}
