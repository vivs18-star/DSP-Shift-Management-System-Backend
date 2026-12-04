import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, LessThan, Not, Repository } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { ClientChecklistJobNotifier } from './client-checklist-job.notifier';
import {
  ClientChecklistService,
  type ClientChecklistResult,
} from './client-checklist.service';
import {
  ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES,
  ClientChecklistJob,
  ClientChecklistJobStatus,
} from './entities/client-checklist-job.entity';

/** OCR is CPU-heavy; keep a small per-instance limit. */
export const MAX_CONCURRENT_CHECKLIST_JOBS = 2;
export const CHECKLIST_JOB_HEARTBEAT_MS = 30_000;
export const CHECKLIST_JOB_STALE_MS = 3 * 60_000;
/** Queued jobs younger than this are left to the instance that created them. */
export const CHECKLIST_JOB_ORPHAN_MS = 60_000;
export const CHECKLIST_JOB_MAX_ATTEMPTS = 2;
export const CHECKLIST_JOB_RETENTION_DAYS = 7;

const GENERIC_FAILURE_MESSAGE =
  'Checklist suggestions could not be generated. Please try again.';
const INTERRUPTED_MESSAGE =
  'Checklist generation was interrupted. Please try again.';

/** Client-facing message; only 4xx messages are written for end users. */
export function checklistJobErrorMessage(error: unknown): string {
  if (error instanceof HttpException && error.getStatus() < 500) {
    return error.message || GENERIC_FAILURE_MESSAGE;
  }
  return GENERIC_FAILURE_MESSAGE;
}

type FinishPatch =
  | {
      status: ClientChecklistJobStatus.COMPLETED;
      result: ClientChecklistResult;
    }
  | { status: ClientChecklistJobStatus.FAILED; errorMessage: string };

@Injectable()
export class ClientChecklistJobRunner {
  private readonly logger = new Logger(ClientChecklistJobRunner.name);
  private readonly pending: string[] = [];
  private readonly running = new Set<string>();
  private readonly waiters = new Map<string, Array<() => void>>();

  constructor(
    @InjectRepository(ClientChecklistJob)
    private readonly jobRepo: Repository<ClientChecklistJob>,
    private readonly clientChecklistService: ClientChecklistService,
    private readonly notifier: ClientChecklistJobNotifier,
    private readonly dataSource: DataSource,
  ) {}

  /** Queue a job locally; resolves once this instance stops working on it. */
  enqueue(jobId: string): Promise<void> {
    const settled = new Promise<void>((resolve) => {
      this.waiters.set(jobId, [...(this.waiters.get(jobId) ?? []), resolve]);
    });
    if (!this.running.has(jobId) && !this.pending.includes(jobId)) {
      this.pending.push(jobId);
    }
    this.pump();
    return settled;
  }

  /**
   * Flags the job so completion sends notifications. Returns false when the
   * job already finished, in which case the caller should deliver inline.
   */
  async markDeliverInBackground(jobId: string): Promise<boolean> {
    const updated = await this.jobRepo.update(
      { id: jobId, status: In(ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES) },
      { deliverInBackground: true },
    );
    return (updated.affected ?? 0) > 0;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async sweepCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.CHECKLIST_JOB_SWEEP,
      () => this.sweep(),
    );
  }

  async sweep(): Promise<void> {
    try {
      await this.recoverStaleJobs();
      await this.adoptOrphanedJobs();
    } catch (error) {
      this.logger.warn(
        `Checklist job sweep failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeExpiredJobsCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.CHECKLIST_JOB_PURGE,
      () => this.purgeExpiredJobs(),
    );
  }

  async purgeExpiredJobs(): Promise<void> {
    const cutoff = new Date(
      Date.now() - CHECKLIST_JOB_RETENTION_DAYS * 24 * 60 * 60_000,
    );
    const deleted = await this.jobRepo.delete({
      createdAt: LessThan(cutoff),
      status: Not(In(ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES)),
    });
    if (deleted.affected) {
      this.logger.log(`Purged ${deleted.affected} expired checklist job(s)`);
    }
  }

  private pump(): void {
    while (
      this.running.size < MAX_CONCURRENT_CHECKLIST_JOBS &&
      this.pending.length
    ) {
      const jobId = this.pending.shift() as string;
      this.running.add(jobId);
      void this.execute(jobId)
        .catch((error: unknown) => {
          this.logger.error(
            `Checklist job ${jobId} crashed: ${error instanceof Error ? error.name : 'unknown'}`,
          );
        })
        .finally(() => {
          this.running.delete(jobId);
          const resolvers = this.waiters.get(jobId) ?? [];
          this.waiters.delete(jobId);
          resolvers.forEach((resolve) => resolve());
          this.pump();
        });
    }
  }

  private async execute(jobId: string): Promise<void> {
    const job = await this.claim(jobId);
    if (!job) return;

    const heartbeat = setInterval(() => {
      void this.touch(jobId, {});
    }, CHECKLIST_JOB_HEARTBEAT_MS);

    try {
      const result = await this.clientChecklistService.run(
        { clientId: job.clientId, fileId: job.fileId },
        job.orgId,
        job.requestedBy,
        {
          onOcrProgress: (processedPages, totalPages) => {
            void this.touch(jobId, { processedPages, totalPages });
          },
          onGenerating: () =>
            this.touch(jobId, { status: ClientChecklistJobStatus.GENERATING }),
        },
      );
      await this.finish(jobId, {
        status: ClientChecklistJobStatus.COMPLETED,
        result,
      });
    } catch (error) {
      this.logger.warn(
        `Checklist job ${jobId} failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      await this.finish(jobId, {
        status: ClientChecklistJobStatus.FAILED,
        errorMessage: checklistJobErrorMessage(error),
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Atomic queued → extracting transition; only one instance wins. */
  private async claim(jobId: string): Promise<ClientChecklistJob | null> {
    const now = new Date();
    const claimed = await this.jobRepo
      .createQueryBuilder()
      .update(ClientChecklistJob)
      .set({
        status: ClientChecklistJobStatus.EXTRACTING,
        attempts: () => 'attempts + 1',
        startedAt: now,
        heartbeatAt: now,
      })
      .where('id = :jobId AND status = :queued', {
        jobId,
        queued: ClientChecklistJobStatus.QUEUED,
      })
      .execute();
    if (!claimed.affected) return null;
    return this.jobRepo.findOne({ where: { id: jobId } });
  }

  private async touch(
    jobId: string,
    patch: Partial<
      Pick<ClientChecklistJob, 'status' | 'processedPages' | 'totalPages'>
    >,
  ): Promise<void> {
    await this.jobRepo
      .update(
        { id: jobId, status: In(ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES) },
        { ...patch, heartbeatAt: new Date() },
      )
      .catch(() => undefined);
  }

  /**
   * Terminal transition guarded on an active status, so a job finishes once.
   * Notifies only when the requester was no longer waiting on the request.
   */
  private async finish(jobId: string, patch: FinishPatch): Promise<void> {
    const updated = await this.jobRepo
      .createQueryBuilder()
      .update(ClientChecklistJob)
      .set({ ...patch, completedAt: new Date(), heartbeatAt: null })
      .where('id = :jobId AND status IN (:...active)', {
        jobId,
        active: ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES,
      })
      .returning('deliver_in_background')
      .execute();
    if (!updated.affected) return;

    const rows = updated.raw as Array<{ deliver_in_background?: boolean }>;
    if (!rows[0]?.deliver_in_background) return;

    const job = await this.jobRepo.findOne({ where: { id: jobId } });
    if (job) await this.notifier.notifyFinished(job);
  }

  private async recoverStaleJobs(): Promise<void> {
    const staleBefore = LessThan(new Date(Date.now() - CHECKLIST_JOB_STALE_MS));
    const stale = await this.jobRepo.find({
      where: {
        status: In([
          ClientChecklistJobStatus.EXTRACTING,
          ClientChecklistJobStatus.GENERATING,
        ]),
        heartbeatAt: staleBefore,
      },
      take: 20,
    });

    for (const job of stale) {
      if (this.running.has(job.id)) continue;
      if (job.attempts >= CHECKLIST_JOB_MAX_ATTEMPTS) {
        await this.finish(job.id, {
          status: ClientChecklistJobStatus.FAILED,
          errorMessage: INTERRUPTED_MESSAGE,
        });
        continue;
      }
      const requeued = await this.jobRepo.update(
        { id: job.id, status: job.status, heartbeatAt: staleBefore },
        { status: ClientChecklistJobStatus.QUEUED, heartbeatAt: null },
      );
      if (requeued.affected) void this.enqueue(job.id);
    }
  }

  private async adoptOrphanedJobs(): Promise<void> {
    const orphaned = await this.jobRepo.find({
      where: {
        status: ClientChecklistJobStatus.QUEUED,
        updatedAt: LessThan(new Date(Date.now() - CHECKLIST_JOB_ORPHAN_MS)),
      },
      order: { createdAt: 'ASC' },
      take: 20,
    });
    for (const job of orphaned) {
      if (!this.running.has(job.id) && !this.pending.includes(job.id)) {
        void this.enqueue(job.id);
      }
    }
  }
}
