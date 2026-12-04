import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Repository } from 'typeorm';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { Workflow } from './entities/workflow.entity';
import { WorkflowScheduledJob } from './entities/workflow-scheduled-job.entity';
import { WorkflowLog } from './entities/workflow-log.entity';
import {
  WorkflowLogStatus,
  WorkflowScheduledJobStatus,
  WorkflowStatus,
} from '@modules/workflow/types';
import { WorkflowEngineService } from './workflow-engine.service';

@Injectable()
export class WorkflowSchedulerService {
  private readonly logger = new Logger(WorkflowSchedulerService.name);

  constructor(
    @InjectRepository(WorkflowScheduledJob)
    private readonly scheduledJobRepository: Repository<WorkflowScheduledJob>,
    @InjectRepository(Workflow)
    private readonly workflowRepository: Repository<Workflow>,
    @InjectRepository(WorkflowLog)
    private readonly workflowLogRepository: Repository<WorkflowLog>,
    private readonly workflowEngine: WorkflowEngineService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueJobsCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.WORKFLOW_DUE_JOBS,
      () => this.processDueJobs(),
    );
  }

  async processDueJobs(): Promise<void> {
    const dueJobs = await this.scheduledJobRepository.find({
      where: {
        status: WorkflowScheduledJobStatus.PENDING,
        runAt: LessThanOrEqual(new Date()),
      },
      order: { runAt: 'ASC' },
      take: 10,
    });

    for (const job of dueJobs) {
      await this.processJob(job).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Scheduled workflow job ${job.id} failed: ${message}`,
        );
      });
    }
  }

  private async processJob(job: WorkflowScheduledJob): Promise<void> {
    const locked = await this.scheduledJobRepository.update(
      {
        id: job.id,
        status: WorkflowScheduledJobStatus.PENDING,
      },
      {
        status: WorkflowScheduledJobStatus.RUNNING,
        lockedAt: new Date(),
        attempts: job.attempts + 1,
        errorMessage: null,
      },
    );

    if (!locked.affected) return;

    try {
      const workflow = await this.workflowRepository.findOne({
        where: { id: job.workflowId, orgId: job.orgId },
        relations: ['steps', 'connections'],
      });

      if (!workflow || workflow.deletedAt) {
        throw new BadRequestException('Workflow no longer exists');
      }
      if (workflow.status !== String(WorkflowStatus.ACTIVE)) {
        throw new BadRequestException('Workflow is no longer active');
      }

      const startStepIds = this.workflowEngine.getNextStepIds(
        workflow,
        job.scheduleStepId,
      );

      const scheduleStep = (workflow.steps ?? []).find(
        (step) => step.id === job.scheduleStepId,
      );
      if (
        scheduleStep &&
        (await this.workflowEngine.isReminderStopConditionMetForStep(
          workflow,
          scheduleStep.properties ?? {},
          job.triggerContext ?? {},
          job.orgId,
        ))
      ) {
        await this.markSourceLogSuccess(job.sourceLogId);
        await this.markCompleted(job.id, null);
        return;
      }

      if (startStepIds.length === 0) {
        await this.markSourceLogSuccess(job.sourceLogId);
        await this.markCompleted(job.id, null);
        return;
      }

      const resumeLog = await this.workflowEngine.executeWorkflow(
        workflow,
        job.triggerContext ?? {},
        {
          orgId: job.orgId,
          persistLog: true,
          appendToLogId: job.sourceLogId ?? undefined,
          startStepIds,
        },
      );

      await this.markCompleted(job.id, resumeLog?.id ?? null);
      await this.scheduleNextRepeat(job);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.markSourceLogFailed(job.sourceLogId, message);
      await this.scheduledJobRepository.update(job.id, {
        status: WorkflowScheduledJobStatus.FAILED,
        errorMessage: message,
        completedAt: new Date(),
      });
      throw error;
    }
  }

  private async markCompleted(
    jobId: string,
    resumeLogId: string | null,
  ): Promise<void> {
    await this.scheduledJobRepository.update(jobId, {
      status: WorkflowScheduledJobStatus.COMPLETED,
      resumeLogId,
      completedAt: new Date(),
    });
  }

  private async scheduleNextRepeat(job: WorkflowScheduledJob): Promise<void> {
    if (!job.repeatUntilResolved || !job.repeatIntervalMinutes) return;
    if (job.maxAttempts && job.attempts >= job.maxAttempts) return;
    if (this.isWithinQuietHours(job)) return;
    if (job.repeatKey) {
      const existing = await this.scheduledJobRepository.count({
        where: {
          repeatKey: job.repeatKey,
          status: WorkflowScheduledJobStatus.PENDING,
        },
      });
      if (existing > 0) return;
    }

    const runAt = new Date(Date.now() + job.repeatIntervalMinutes * 60_000);
    await this.scheduledJobRepository.save(
      this.scheduledJobRepository.create({
        workflowId: job.workflowId,
        orgId: job.orgId,
        scheduleStepId: job.scheduleStepId,
        sourceLogId: job.sourceLogId,
        scheduleTiming: job.scheduleTiming,
        runAt,
        status: WorkflowScheduledJobStatus.PENDING,
        triggerContext: job.triggerContext,
        repeatUntilResolved: true,
        repeatIntervalMinutes: job.repeatIntervalMinutes,
        maxAttempts: job.maxAttempts,
        quietHoursStart: job.quietHoursStart,
        quietHoursEnd: job.quietHoursEnd,
        repeatKey: job.repeatKey,
        attempts: job.attempts + 1,
      }),
    );
  }

  private isWithinQuietHours(job: WorkflowScheduledJob): boolean {
    const start = this.parseClock(job.quietHoursStart);
    const end = this.parseClock(job.quietHoursEnd);
    if (start === null || end === null) return false;
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    return start < end
      ? minutes >= start && minutes < end
      : minutes >= start || minutes < end;
  }

  private parseClock(value: string | null): number | null {
    if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
    const [hours, minutes] = value.split(':').map(Number);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  private async markSourceLogSuccess(logId: string | null): Promise<void> {
    if (!logId) return;
    await this.workflowLogRepository.update(logId, {
      status: WorkflowLogStatus.SUCCESS,
      completedAt: new Date(),
      errorMessage: null,
    });
  }

  private async markSourceLogFailed(
    logId: string | null,
    message: string,
  ): Promise<void> {
    if (!logId) return;
    await this.workflowLogRepository.update(logId, {
      status: WorkflowLogStatus.FAILED,
      completedAt: new Date(),
      errorMessage: message,
    });
  }
}
