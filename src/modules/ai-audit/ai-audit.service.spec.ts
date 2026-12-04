import type { DataSource, Repository } from 'typeorm';
import type { AppLogger } from '@common/logger/app.logger';
import type { MailService } from '@shared/mail/mail.service';
import {
  AiAuditCategory,
  AiAuditPeriodType,
  AiAuditRunStatus,
  AiAuditTrigger,
} from './ai-audit.constants';
import type { AiAuditCollector } from './ai-audit.collector';
import { emptyAuditCounts } from './ai-audit.metrics';
import { periodContaining } from './ai-audit.period';
import {
  AiAuditService,
  buildAuditEmail,
  summarizeAuditResults,
} from './ai-audit.service';
import type { AiAuditResult } from './entities/ai-audit-result.entity';
import type { AiAuditRun } from './entities/ai-audit-run.entity';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const PERIOD = periodContaining(AiAuditPeriodType.WEEKLY, new Date(2026, 2, 3));

const allCategoryCounts = () => ({
  [AiAuditCategory.CARE_PLAN_ALIGN]: {
    ...emptyAuditCounts(),
    totalDecisions: 10,
    reviewed: 10,
    truePositives: 9,
    falsePositives: 1,
  },
  [AiAuditCategory.SHIFT_SUMMARY]: emptyAuditCounts(),
  [AiAuditCategory.INCIDENT_DETECTION]: emptyAuditCounts(),
  [AiAuditCategory.CARE_PLAN_VALIDATION]: {
    ...emptyAuditCounts(),
    totalDecisions: 10,
    reviewed: 10,
    truePositives: 2,
    trueNegatives: 6,
    falsePositives: 1,
    falseNegatives: 1,
  },
  [AiAuditCategory.WORKFLOW_AUTOMATION]: {
    ...emptyAuditCounts(),
    totalDecisions: 4,
  },
});

function makeService(existingRun: Partial<AiAuditRun> | null = null) {
  const saved: AiAuditRun[] = [];
  const runRepository = {
    findOne: jest.fn().mockImplementation(({ where }) => {
      if (where.status === AiAuditRunStatus.COMPLETED) {
        return Promise.resolve(null); // no previous period
      }
      return Promise.resolve(existingRun);
    }),
    create: jest.fn().mockImplementation((value) => ({ ...value })),
    save: jest.fn().mockImplementation((value: AiAuditRun) => {
      const run = { id: value.id ?? 'run-1', ...value } as AiAuditRun;
      saved.push({ ...run });
      return Promise.resolve(run);
    }),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const resultRepository = {
    create: jest.fn().mockImplementation((value) => ({ ...value })),
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
    save: jest
      .fn()
      .mockImplementation((value: AiAuditResult[]) => Promise.resolve(value)),
  };
  const collector = {
    collect: jest.fn().mockResolvedValue(allCategoryCounts()),
  };
  const mailService = { sendRawMail: jest.fn().mockResolvedValue('ok') };
  const logger = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  const dataSource = { query: jest.fn().mockResolvedValue([]) };

  const service = new AiAuditService(
    runRepository as unknown as Repository<AiAuditRun>,
    resultRepository as unknown as Repository<AiAuditResult>,
    collector as unknown as AiAuditCollector,
    mailService as unknown as MailService,
    logger as unknown as AppLogger,
    dataSource as unknown as DataSource,
  );

  return {
    service,
    runRepository,
    resultRepository,
    collector,
    mailService,
    logger,
    saved,
  };
}

describe('AiAuditService.runAudit', () => {
  const originalSmtp = process.env.SMTP_HOST;

  beforeEach(() => {
    delete process.env.SMTP_HOST;
  });

  afterAll(() => {
    if (originalSmtp === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = originalSmtp;
  });

  it('audits a new period and stores one result per category', async () => {
    const { service, resultRepository, collector, mailService } =
      makeService();

    const { run, executed } = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.SCHEDULED,
    });

    expect(executed).toBe(true);
    expect(collector.collect).toHaveBeenCalledWith(ORG_ID, PERIOD);
    expect(run.status).toBe(AiAuditRunStatus.COMPLETED);
    const results = resultRepository.save.mock.calls[0][0] as AiAuditResult[];
    expect(results.map((r) => r.category)).toEqual(
      Object.values(AiAuditCategory),
    );
    // (9 + 2 + 6) correct of (10 + 10) human-judged decisions.
    expect(run.summary?.overallAccuracy).toBe(0.85);
    expect(run.summary?.falsePositives).toBe(2);
    expect(run.summary?.falseNegatives).toBe(1);
    // SMTP is not configured, so no email is attempted.
    expect(mailService.sendRawMail).not.toHaveBeenCalled();
  });

  it('does not re-audit a completed period', async () => {
    const existing = {
      id: 'run-existing',
      orgId: ORG_ID,
      status: AiAuditRunStatus.COMPLETED,
    };
    const { service, collector } = makeService(existing);

    const outcome = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.SCHEDULED,
    });

    expect(outcome.executed).toBe(false);
    expect(outcome.run.id).toBe('run-existing');
    expect(collector.collect).not.toHaveBeenCalled();
  });

  it('leaves a run that is still in progress alone', async () => {
    const { service, collector } = makeService({
      id: 'run-active',
      status: AiAuditRunStatus.RUNNING,
      startedAt: new Date(),
    });

    const outcome = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.MANUAL,
      force: true,
    });

    expect(outcome.executed).toBe(false);
    expect(collector.collect).not.toHaveBeenCalled();
  });

  it('re-audits a completed period when forced', async () => {
    const { service, collector } = makeService({
      id: 'run-existing',
      orgId: ORG_ID,
      status: AiAuditRunStatus.COMPLETED,
      attempts: 1,
    });

    const outcome = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.MANUAL,
      force: true,
    });

    expect(outcome.executed).toBe(true);
    expect(outcome.run.attempts).toBe(2);
    expect(collector.collect).toHaveBeenCalled();
  });

  it('retries a failed run without force', async () => {
    const { service, collector } = makeService({
      id: 'run-failed',
      orgId: ORG_ID,
      status: AiAuditRunStatus.FAILED,
      attempts: 1,
    });

    const outcome = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.SCHEDULED,
    });

    expect(outcome.executed).toBe(true);
    expect(outcome.run.status).toBe(AiAuditRunStatus.COMPLETED);
    expect(collector.collect).toHaveBeenCalled();
  });

  it('marks the run failed instead of throwing when collection fails', async () => {
    const { service, collector, saved, logger } = makeService();
    collector.collect.mockRejectedValueOnce(new Error('db down'));

    const outcome = await service.runAudit(ORG_ID, PERIOD, {
      trigger: AiAuditTrigger.SCHEDULED,
    });

    expect(outcome.run.status).toBe(AiAuditRunStatus.FAILED);
    expect(outcome.run.errorMessage).toBe('db down');
    expect(saved[saved.length - 1].status).toBe(AiAuditRunStatus.FAILED);
    expect(logger.error).toHaveBeenCalled();
  });

  it('emails admins when SMTP is configured', async () => {
    process.env.SMTP_HOST = 'smtp.example.test';
    const { service, mailService } = makeService();
    const previous = process.env.AI_AUDIT_REPORT_RECIPIENTS;
    process.env.AI_AUDIT_REPORT_RECIPIENTS = 'a@example.test, b@example.test';
    try {
      await service.runAudit(ORG_ID, PERIOD, {
        trigger: AiAuditTrigger.SCHEDULED,
      });
    } finally {
      if (previous === undefined) {
        delete process.env.AI_AUDIT_REPORT_RECIPIENTS;
      } else {
        process.env.AI_AUDIT_REPORT_RECIPIENTS = previous;
      }
    }
    expect(mailService.sendRawMail).toHaveBeenCalledTimes(2);
  });
});

describe('summarizeAuditResults', () => {
  it('excludes categories without a human verdict from accuracy', () => {
    const summary = summarizeAuditResults(
      [
        {
          category: AiAuditCategory.SHIFT_SUMMARY,
          totalDecisions: 4,
          reviewed: 4,
          pending: 0,
          truePositives: 3,
          falsePositives: 1,
          trueNegatives: 0,
          falseNegatives: 0,
          errors: 0,
          findings: [],
        },
        {
          category: AiAuditCategory.WORKFLOW_AUTOMATION,
          totalDecisions: 10,
          reviewed: 0,
          pending: 0,
          truePositives: 0,
          falsePositives: 0,
          trueNegatives: 0,
          falseNegatives: 0,
          errors: 3,
          findings: [
            { code: 'HIGH_ERROR_RATE', severity: 'CRITICAL', message: 'x' },
          ],
        },
      ],
      0.5,
    );
    expect(summary.overallAccuracy).toBe(0.75);
    expect(summary.accuracyDelta).toBe(0.25);
    expect(summary.totalDecisions).toBe(14);
    expect(summary.errors).toBe(3);
    expect(summary.criticalCount).toBe(1);
  });
});

describe('buildAuditEmail', () => {
  it('builds a PHI-free summary with the inclusive period range', () => {
    const email = buildAuditEmail({
      periodType: AiAuditPeriodType.WEEKLY,
      periodStart: PERIOD.start,
      periodEnd: PERIOD.end,
      summary: summarizeAuditResults([], null),
      results: [],
    } as unknown as AiAuditRun);
    expect(email.subject).toBe(
      'Weekly AI accuracy audit: 2026-03-02 to 2026-03-08',
    );
    expect(email.text).toContain('Overall accuracy: n/a');
  });
});
