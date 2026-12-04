import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import { combineName, successResponse } from '@common/utils';
import { Patient } from '@modules/patient/entities/patient.entity';
import { clientChecklistJobRecipients } from './client-checklist-job.notifier';
import {
  CHECKLIST_JOB_RETENTION_DAYS,
  ClientChecklistJobRunner,
} from './client-checklist-job.runner';
import { ClientChecklistService } from './client-checklist.service';
import type { DocumentInspection } from './document-text.extractor';
import { GenerateClientChecklistDto } from './dto/generate-client-checklist.dto';
import {
  ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES,
  ClientChecklistJob,
  ClientChecklistJobStatus,
} from './entities/client-checklist-job.entity';

/** Stay well under the 60s gateway timeout before handing off to background. */
export const SYNC_WAIT_MS = 25_000;
/** Text-only documents above this size go straight to background. */
export const SYNC_MAX_TEXT_CHARS = 40_000;

export type ClientChecklistGenerateMode = 'completed' | 'queued';

export interface ClientChecklistJobView {
  id: string;
  clientId: string;
  clientName: string | null;
  fileId: string;
  filename: string;
  status: ClientChecklistJobStatus;
  processedPages: number;
  totalPages: number;
  suggestionCount: number | null;
  errorMessage: string | null;
  createdAt: Date;
  completedAt: Date | null;
  reviewedAt: Date | null;
  result?: ClientChecklistJob['result'];
}

/** Background when OCR is needed or the text is large; inline otherwise. */
export function shouldRunInBackground(
  inspection: DocumentInspection | null,
): boolean {
  if (!inspection) return false;
  return (
    inspection.scannedPages > 0 || inspection.textChars > SYNC_MAX_TEXT_CHARS
  );
}

function isUniqueViolation(error: unknown): boolean {
  const code =
    (error as { code?: string; driverError?: { code?: string } })?.code ??
    (error as { driverError?: { code?: string } })?.driverError?.code;
  return code === '23505';
}

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());

@Injectable()
export class ClientChecklistJobService {
  constructor(
    @InjectRepository(ClientChecklistJob)
    private readonly jobRepo: Repository<ClientChecklistJob>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    private readonly clientChecklistService: ClientChecklistService,
    private readonly runner: ClientChecklistJobRunner,
  ) {}

  /**
   * Starts (or joins) a generation job. Small text documents usually finish
   * inside the request; scanned or large ones return `queued` immediately.
   */
  async generate(
    dto: GenerateClientChecklistDto,
    orgId: string,
    userId: string,
  ) {
    const source = await this.clientChecklistService.loadSource(dto, orgId);

    const running = await this.findActiveJob(orgId, dto.clientId, dto.fileId);
    if (running) {
      return this.queuedResponse(await this.joinJob(running, userId));
    }

    const inspection = await this.clientChecklistService.inspectSource(
      source.file,
      dto.clientId,
      orgId,
    );
    const background = shouldRunInBackground(inspection);

    const job = await this.createJob({
      orgId,
      clientId: dto.clientId,
      fileId: dto.fileId,
      filename: source.file.originalFilename,
      requestedBy: userId,
      deliverInBackground: background,
      totalPages: inspection?.scannedPages ?? 0,
    });
    if (job.requestedBy !== userId) {
      return this.queuedResponse(await this.joinJob(job, userId));
    }

    const settled = this.runner.enqueue(job.id);
    if (background) return this.queuedResponse(job);

    await Promise.race([settled, delay(SYNC_WAIT_MS)]);
    if (await this.runner.markDeliverInBackground(job.id)) {
      return this.queuedResponse(await this.reload(job.id));
    }
    return this.inlineResponse(job.id);
  }

  /** Jobs for the tray: running, or finished but not yet reviewed. */
  async listActive(orgId: string, userId: string) {
    const since = this.retentionCutoff();
    const jobs = await this.jobRepo
      .createQueryBuilder('job')
      .where('job.org_id = :orgId', { orgId })
      .andWhere('job.created_at > :since', { since })
      .andWhere(
        '(job.requested_by = :userId OR :userId = ANY(job.notify_user_ids))',
        { userId },
      )
      .andWhere(
        `(job.status IN (:...active) OR (job.deliver_in_background = true AND job.reviewed_at IS NULL))`,
        { active: ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES },
      )
      .orderBy('job.created_at', 'DESC')
      .take(20)
      .getMany();
    return successResponse(
      await this.toViews(jobs, false),
      'Checklist jobs fetched',
    );
  }

  async getJob(jobId: string, orgId: string) {
    const job = await this.jobRepo.findOne({ where: { id: jobId, orgId } });
    if (!job) throw new NotFoundException('Checklist job not found.');
    const [view] = await this.toViews([job], true);
    return successResponse(view, 'Checklist job fetched');
  }

  /** Most recent job for one client document within the retention window. */
  async getLatest(orgId: string, clientId: string, fileId: string) {
    const job = await this.jobRepo.findOne({
      where: {
        orgId,
        clientId,
        fileId,
        createdAt: MoreThan(this.retentionCutoff()),
      },
      order: { createdAt: 'DESC' },
    });
    const [view] = job ? await this.toViews([job], true) : [null];
    return successResponse(view, 'Latest checklist job fetched');
  }

  async markReviewed(jobId: string, orgId: string) {
    const updated = await this.jobRepo.update(
      { id: jobId, orgId, status: In(this.finishedStatuses()) },
      { reviewedAt: new Date() },
    );
    if (!updated.affected) {
      throw new NotFoundException('Finished checklist job not found.');
    }
    return successResponse(null, 'Checklist job marked as reviewed');
  }

  private async inlineResponse(jobId: string) {
    await this.jobRepo.update({ id: jobId }, { reviewedAt: new Date() });
    const job = await this.reload(jobId);
    if (job.status === ClientChecklistJobStatus.FAILED) {
      throw new BadRequestException(job.errorMessage);
    }
    const [view] = await this.toViews([job], true);
    const mode: ClientChecklistGenerateMode = 'completed';
    return successResponse(
      { mode, job: view },
      'Checklist suggestions generated',
    );
  }

  private async queuedResponse(job: ClientChecklistJob) {
    const [view] = await this.toViews([job], false);
    const mode: ClientChecklistGenerateMode = 'queued';
    return successResponse(
      { mode, job: view },
      'Checklist generation continues in the background',
    );
  }

  /** A second requester waits on the running job instead of starting another. */
  private async joinJob(
    job: ClientChecklistJob,
    userId: string,
  ): Promise<ClientChecklistJob> {
    if (!clientChecklistJobRecipients(job).includes(userId)) {
      await this.jobRepo
        .createQueryBuilder()
        .update(ClientChecklistJob)
        .set({
          notifyUserIds: () => 'array_append(notify_user_ids, :userId)',
        })
        .where('id = :jobId', { jobId: job.id })
        .setParameter('userId', userId)
        .execute();
    }
    await this.runner.markDeliverInBackground(job.id);
    return this.reload(job.id);
  }

  /** Insert, falling back to the concurrent job that won the unique index. */
  private async createJob(
    values: Pick<
      ClientChecklistJob,
      | 'orgId'
      | 'clientId'
      | 'fileId'
      | 'filename'
      | 'requestedBy'
      | 'deliverInBackground'
      | 'totalPages'
    >,
  ): Promise<ClientChecklistJob> {
    try {
      return await this.jobRepo.save(
        this.jobRepo.create({
          ...values,
          status: ClientChecklistJobStatus.QUEUED,
          notifyUserIds: [],
        }),
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner = await this.findActiveJob(
        values.orgId,
        values.clientId,
        values.fileId,
      );
      if (!winner) throw error;
      return winner;
    }
  }

  private findActiveJob(orgId: string, clientId: string, fileId: string) {
    return this.jobRepo.findOne({
      where: {
        orgId,
        clientId,
        fileId,
        status: In(ACTIVE_CLIENT_CHECKLIST_JOB_STATUSES),
      },
    });
  }

  private async reload(jobId: string): Promise<ClientChecklistJob> {
    return this.jobRepo.findOneOrFail({ where: { id: jobId } });
  }

  private finishedStatuses() {
    return [
      ClientChecklistJobStatus.COMPLETED,
      ClientChecklistJobStatus.FAILED,
    ];
  }

  private retentionCutoff(): Date {
    return new Date(
      Date.now() - CHECKLIST_JOB_RETENTION_DAYS * 24 * 60 * 60_000,
    );
  }

  private async toViews(
    jobs: ClientChecklistJob[],
    includeResult: boolean,
  ): Promise<ClientChecklistJobView[]> {
    const clientIds = [...new Set(jobs.map((job) => job.clientId))];
    const clients = clientIds.length
      ? await this.patientRepo.find({
          where: { id: In(clientIds) },
          select: ['id', 'firstName', 'lastName'],
        })
      : [];
    const names = new Map(
      clients.map((client) => [
        client.id,
        combineName({ names: [client.firstName, client.lastName] }),
      ]),
    );

    return jobs.map((job) => {
      const name = names.get(job.clientId);
      return {
        id: job.id,
        clientId: job.clientId,
        clientName: name && name !== '-' ? name : null,
        fileId: job.fileId,
        filename: job.filename,
        status: job.status,
        processedPages: job.processedPages,
        totalPages: job.totalPages,
        suggestionCount: job.result?.suggestions.length ?? null,
        errorMessage: job.errorMessage,
        createdAt: job.createdAt,
        completedAt: job.completedAt,
        reviewedAt: job.reviewedAt,
        ...(includeResult ? { result: job.result } : {}),
      };
    });
  }
}
