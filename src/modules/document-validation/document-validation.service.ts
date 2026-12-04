import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  In,
  IsNull,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import { combineName, successResponse } from '@common/utils';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { Organization } from '@modules/organization/entities/organization.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailService } from '@shared/mail/mail.service';
import { classifyDocumentCategory } from './document-category.classifier';
import { DocumentValidationAiReviewer } from './document-validation-ai.reviewer';
import {
  DOCUMENT_VALIDATION_DEFAULTS,
  DocumentValidationFlaggedBy,
  DocumentValidationReviewDecision,
  DocumentValidationReviewStatus,
  DocumentValidationRunKind,
  DocumentValidationRunStatus,
  DocumentValidationVerdict,
  isGenericDocumentCategory,
} from './document-validation.types';
import {
  ListDocumentValidationFindingsQueryDto,
  ListDocumentValidationRunsQueryDto,
  ReviewDocumentValidationFindingDto,
  StartDocumentValidationAiAuditDto,
  StartDocumentValidationBotRunDto,
} from './dto/document-validation.dto';
import { DocumentValidationFinding } from './entities/document-validation-finding.entity';
import { DocumentValidationRun } from './entities/document-validation-run.entity';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The AI audit picks its sample from at most this many unchecked findings. */
const AI_CANDIDATE_POOL = 500;

export function daysAgo(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

/** Category a file was uploaded as: its client file type, else its document type. */
export function resolveFileCategory(file: FileRecord): string | null {
  const category =
    file.clientFileType?.name?.trim() || file.documentType?.trim() || '';
  return isGenericDocumentCategory(category) ? null : category;
}

/** Whether the AI's verdict on a bot finding needs a human to look at it. */
export function aiVerdictNeedsReview(
  botVerdict: DocumentValidationVerdict,
  aiVerdict: DocumentValidationVerdict,
): boolean {
  if (botVerdict === aiVerdict) return false;
  return (
    botVerdict === DocumentValidationVerdict.MISMATCH ||
    aiVerdict === DocumentValidationVerdict.MISMATCH
  );
}

/**
 * Sample for the AI audit: up to half from the bot's MISMATCH / UNCERTAIN
 * verdicts (did the bot flag correctly?), the rest from its MATCH verdicts
 * (did the bot miss anything?), topping up from either side when one is short.
 */
export function selectAuditSample<
  T extends { botVerdict: DocumentValidationVerdict },
>(candidates: T[], size: number): T[] {
  if (size <= 0) return [];
  const flagged = candidates.filter(
    (c) => c.botVerdict !== DocumentValidationVerdict.MATCH,
  );
  const matched = candidates.filter(
    (c) => c.botVerdict === DocumentValidationVerdict.MATCH,
  );
  const flaggedQuota = Math.min(flagged.length, Math.ceil(size / 2));
  const matchedQuota = Math.min(matched.length, size - flaggedQuota);
  const sample = [
    ...flagged.slice(0, flaggedQuota),
    ...matched.slice(0, matchedQuota),
  ];
  const remaining = size - sample.length;
  if (remaining > 0) {
    sample.push(...flagged.slice(flaggedQuota, flaggedQuota + remaining));
  }
  return sample;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class DocumentValidationService {
  private readonly logger = new Logger(DocumentValidationService.name);

  constructor(
    @InjectRepository(FileRecord)
    private readonly fileRepository: Repository<FileRecord>,
    @InjectRepository(DocumentValidationRun)
    private readonly runRepository: Repository<DocumentValidationRun>,
    @InjectRepository(DocumentValidationFinding)
    private readonly findingRepository: Repository<DocumentValidationFinding>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly aiReviewer: DocumentValidationAiReviewer,
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  private get botLookbackDays(): number {
    return (
      this.configService.get<number>('documentValidation.botLookbackDays') ||
      DOCUMENT_VALIDATION_DEFAULTS.BOT_LOOKBACK_DAYS
    );
  }

  private get aiSampleSize(): number {
    return (
      this.configService.get<number>('documentValidation.aiSampleSize') ||
      DOCUMENT_VALIDATION_DEFAULTS.AI_SAMPLE_SIZE
    );
  }

  // ---------- Scheduled entry points ----------

  async runWeeklyBotForAllOrgs(): Promise<void> {
    const since = daysAgo(this.botLookbackDays);
    for (const orgId of await this.listOrgIds()) {
      try {
        const run = await this.createRun(
          orgId,
          DocumentValidationRunKind.BOT,
          since,
          null,
        );
        await this.executeBotRun(run, since);
      } catch (error) {
        this.logger.error(
          `Document validation bot failed for org ${orgId}: ${errorText(error)}`,
        );
      }
    }
  }

  async runMonthlyAiAuditForAllOrgs(): Promise<void> {
    if (!this.aiReviewer.isConfigured()) {
      this.logger.warn(
        'Document validation AI audit skipped: DOCUMENT_VALIDATION_AI_API_KEY is not set. Bot findings stay bot-only.',
      );
    }
    const since = daysAgo(DOCUMENT_VALIDATION_DEFAULTS.AI_LOOKBACK_DAYS);
    for (const orgId of await this.listOrgIds()) {
      try {
        const run = await this.createRun(
          orgId,
          DocumentValidationRunKind.AI_AUDIT,
          since,
          null,
        );
        await this.executeAiAudit(run, since, this.aiSampleSize);
      } catch (error) {
        this.logger.error(
          `Document validation AI audit failed for org ${orgId}: ${errorText(error)}`,
        );
      }
    }
  }

  // ---------- Manual entry points (admin API) ----------

  async startBotRun(
    orgId: string,
    actorUserId: string,
    dto: StartDocumentValidationBotRunDto,
  ) {
    const since = dto.fullHistory
      ? null
      : daysAgo(dto.lookbackDays ?? this.botLookbackDays);
    const run = await this.createRun(
      orgId,
      DocumentValidationRunKind.BOT,
      since,
      actorUserId,
    );
    this.runInBackground(run, () => this.executeBotRun(run, since));
    return successResponse(run, 'Document validation bot run started');
  }

  async startAiAudit(
    orgId: string,
    actorUserId: string,
    dto: StartDocumentValidationAiAuditDto,
  ) {
    const since = daysAgo(
      dto.lookbackDays ?? DOCUMENT_VALIDATION_DEFAULTS.AI_LOOKBACK_DAYS,
    );
    const run = await this.createRun(
      orgId,
      DocumentValidationRunKind.AI_AUDIT,
      since,
      actorUserId,
    );
    this.runInBackground(run, () =>
      this.executeAiAudit(run, since, dto.sampleSize ?? this.aiSampleSize),
    );
    return successResponse(run, 'Document validation AI audit started');
  }

  async listFindings(
    orgId: string,
    query: ListDocumentValidationFindingsQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: FindOptionsWhere<DocumentValidationFinding> = { orgId };
    if (query.status) where.reviewStatus = query.status;
    if (query.runId) where.runId = query.runId;

    const [rows, total] = await this.findingRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: (page - 1) * limit + rows.length < total,
      },
      'Document validation findings fetched',
    );
  }

  async listRuns(orgId: string, query: ListDocumentValidationRunsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: FindOptionsWhere<DocumentValidationRun> = { orgId };
    if (query.kind) where.kind = query.kind;

    const [rows, total] = await this.runRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: (page - 1) * limit + rows.length < total,
      },
      'Document validation runs fetched',
    );
  }

  async reviewFinding(
    id: string,
    orgId: string,
    actorUserId: string,
    dto: ReviewDocumentValidationFindingDto,
  ) {
    const finding = await this.findingRepository.findOne({
      where: { id, orgId },
    });
    if (!finding) {
      throw new NotFoundException('Document validation finding not found');
    }
    if (
      finding.reviewStatus !== DocumentValidationReviewStatus.PENDING_REVIEW
    ) {
      throw new BadRequestException('This finding is not awaiting review');
    }

    finding.reviewStatus =
      dto.decision === DocumentValidationReviewDecision.CONFIRMED_MISMATCH
        ? DocumentValidationReviewStatus.CONFIRMED_MISMATCH
        : DocumentValidationReviewStatus.DISMISSED;
    finding.reviewedBy = actorUserId;
    finding.reviewedAt = new Date();
    finding.reviewNotes = dto.notes?.trim() || null;

    const saved = await this.findingRepository.save(finding);
    return successResponse(saved, 'Document validation finding reviewed');
  }

  // ---------- Bot ----------

  async executeBotRun(
    run: DocumentValidationRun,
    since: Date | null,
  ): Promise<DocumentValidationRun> {
    try {
      const where: FindOptionsWhere<FileRecord> = {
        orgId: run.orgId,
        isCurrent: true,
      };
      if (since) where.createdAt = MoreThanOrEqual(since);

      const files = await this.fileRepository.find({
        where,
        relations: { clientFileType: true },
        order: { createdAt: 'DESC' },
        take: DOCUMENT_VALIDATION_DEFAULTS.BOT_MAX_FILES_PER_RUN,
      });

      const checked = await this.alreadyCheckedKeys(
        files.map((file) => file.id),
      );

      const findings: DocumentValidationFinding[] = [];
      for (const file of files) {
        const category = resolveFileCategory(file);
        if (!category) continue;
        if (checked.has(`${file.id}|${category}`)) continue;

        try {
          const result = classifyDocumentCategory({
            category,
            originalFilename: file.originalFilename,
            mimeType: file.mimeType,
            tags: file.tags,
          });
          const flagged = result.verdict === DocumentValidationVerdict.MISMATCH;
          findings.push(
            this.findingRepository.create({
              orgId: run.orgId,
              runId: run.id,
              fileId: file.id,
              category: category.slice(0, 120),
              originalFilename: file.originalFilename,
              mimeType: file.mimeType,
              fileTags: file.tags ?? [],
              botVerdict: result.verdict,
              botConfidence: result.confidence,
              botReason: result.reason,
              suggestedCategory: result.suggestedCategory,
              reviewStatus: flagged
                ? DocumentValidationReviewStatus.PENDING_REVIEW
                : DocumentValidationReviewStatus.NOT_REQUIRED,
              flaggedBy: flagged ? DocumentValidationFlaggedBy.BOT : null,
            }),
          );
        } catch (error) {
          run.errorCount += 1;
          this.logger.warn(
            `Document validation bot could not check file ${file.id}: ${errorText(error)}`,
          );
        }
      }

      if (findings.length > 0) {
        await this.findingRepository.save(findings, { chunk: 200 });
      }

      run.filesChecked = findings.length;
      run.flaggedCount = findings.filter(
        (f) => f.reviewStatus === DocumentValidationReviewStatus.PENDING_REVIEW,
      ).length;
      run.status = DocumentValidationRunStatus.COMPLETED;
      run.completedAt = new Date();
      if (run.errorCount > 0) {
        run.errorMessage = `${run.errorCount} file(s) could not be checked.`;
      }
      const saved = await this.runRepository.save(run);
      await this.notifyAdminsIfNeeded(saved);
      return saved;
    } catch (error) {
      return this.failRun(run, error);
    }
  }

  private async alreadyCheckedKeys(fileIds: string[]): Promise<Set<string>> {
    const keys = new Set<string>();
    for (let i = 0; i < fileIds.length; i += 1000) {
      const chunk = fileIds.slice(i, i + 1000);
      if (chunk.length === 0) continue;
      const existing = await this.findingRepository.find({
        where: { fileId: In(chunk) },
        select: { fileId: true, category: true },
      });
      for (const row of existing) keys.add(`${row.fileId}|${row.category}`);
    }
    return keys;
  }

  // ---------- AI audit ----------

  async executeAiAudit(
    run: DocumentValidationRun,
    since: Date,
    sampleSize: number,
  ): Promise<DocumentValidationRun> {
    if (!this.aiReviewer.isConfigured()) {
      run.status = DocumentValidationRunStatus.SKIPPED;
      run.errorMessage =
        'No AI provider configured (DOCUMENT_VALIDATION_AI_API_KEY); bot findings were not audited.';
      run.completedAt = new Date();
      return this.runRepository.save(run);
    }

    try {
      const candidates = await this.findingRepository.find({
        where: {
          orgId: run.orgId,
          aiCheckedAt: IsNull(),
          createdAt: MoreThanOrEqual(since),
        },
        order: { createdAt: 'DESC' },
        take: AI_CANDIDATE_POOL,
      });
      const sample = selectAuditSample(candidates, sampleSize);

      for (const finding of sample) {
        try {
          const result = await this.aiReviewer.review({
            category: finding.category,
            originalFilename: finding.originalFilename,
            mimeType: finding.mimeType,
            tags: finding.fileTags ?? [],
            botVerdict: finding.botVerdict,
            botReason: finding.botReason,
          });
          finding.aiVerdict = result.verdict;
          finding.aiReason = result.reason;
          finding.aiError = null;
          finding.aiRunId = run.id;
          finding.aiCheckedAt = new Date();
          run.filesChecked += 1;

          if (result.verdict === finding.botVerdict) {
            run.agreementCount += 1;
          }
          if (
            finding.reviewStatus ===
              DocumentValidationReviewStatus.NOT_REQUIRED &&
            aiVerdictNeedsReview(finding.botVerdict, result.verdict)
          ) {
            finding.reviewStatus =
              DocumentValidationReviewStatus.PENDING_REVIEW;
            finding.flaggedBy = DocumentValidationFlaggedBy.AI;
            run.flaggedCount += 1;
          }
        } catch (error) {
          finding.aiError = errorText(error).slice(0, 1000);
          finding.aiRunId = run.id;
          run.errorCount += 1;
        }
        await this.findingRepository.save(finding);
      }

      run.status = DocumentValidationRunStatus.COMPLETED;
      run.completedAt = new Date();
      if (run.errorCount > 0) {
        run.errorMessage = `${run.errorCount} finding(s) could not be checked by the AI.`;
      }
      const saved = await this.runRepository.save(run);
      await this.notifyAdminsIfNeeded(saved);
      return saved;
    } catch (error) {
      return this.failRun(run, error);
    }
  }

  // ---------- Shared ----------

  private async listOrgIds(): Promise<string[]> {
    const orgs = await this.organizationRepository.find({
      select: { id: true },
    });
    return orgs.map((org) => org.id);
  }

  private createRun(
    orgId: string,
    kind: DocumentValidationRunKind,
    windowStart: Date | null,
    triggeredBy: string | null,
  ): Promise<DocumentValidationRun> {
    return this.runRepository.save(
      this.runRepository.create({
        orgId,
        kind,
        status: DocumentValidationRunStatus.RUNNING,
        triggeredBy,
        windowStart,
        filesChecked: 0,
        flaggedCount: 0,
        agreementCount: 0,
        errorCount: 0,
        errorMessage: null,
        startedAt: new Date(),
        completedAt: null,
      }),
    );
  }

  private runInBackground(
    run: DocumentValidationRun,
    task: () => Promise<unknown>,
  ): void {
    void task().catch((error: unknown) => {
      this.logger.error(
        `Document validation run ${run.id} crashed: ${errorText(error)}`,
      );
    });
  }

  private async failRun(
    run: DocumentValidationRun,
    error: unknown,
  ): Promise<DocumentValidationRun> {
    this.logger.error(
      `Document validation ${run.kind} run ${run.id} failed: ${errorText(error)}`,
    );
    run.status = DocumentValidationRunStatus.FAILED;
    run.errorMessage = errorText(error).slice(0, 2000);
    run.completedAt = new Date();
    const saved = await this.runRepository.save(run);
    await this.notifyAdminsIfNeeded(saved);
    return saved;
  }

  /** Sends the run to human review when it flagged files or hit errors. */
  async notifyAdminsIfNeeded(run: DocumentValidationRun): Promise<void> {
    const failed = run.status === DocumentValidationRunStatus.FAILED;
    if (!failed && run.flaggedCount === 0 && run.errorCount === 0) return;

    try {
      const admins = await this.findOrgAdmins(run.orgId);
      if (admins.length === 0) return;

      const label =
        run.kind === DocumentValidationRunKind.BOT
          ? 'Weekly document category check'
          : 'Monthly AI audit of document categories';
      const parts: string[] = [];
      if (failed) {
        parts.push(`The run failed: ${run.errorMessage ?? 'unknown error'}.`);
      }
      if (run.flaggedCount > 0) {
        parts.push(
          `${run.flaggedCount} file(s) may be in the wrong category and need review.`,
        );
      }
      if (!failed && run.errorCount > 0) {
        parts.push(`${run.errorCount} item(s) could not be checked.`);
      }
      const title = failed ? `${label} failed` : `${label}: review needed`;
      const message = `${label} — ${parts.join(' ')} Open Files › Category review to resolve them.`;

      await Promise.allSettled([
        this.notificationService.saveAndEmitBulkNotifications(
          admins.map((admin) => ({
            userId: admin.id,
            event: NotificatinEvent.DOCUMENT_VALIDATION_REVIEW,
            title,
            message,
            status: NotificationStatus.UNREAD,
          })),
        ),
        ...admins
          .filter((admin) => admin.email?.trim())
          .map((admin) =>
            this.mailService.sendRawMail({
              to: admin.email,
              subject: title,
              text: `Hello ${
                combineName({ names: [admin.firstName, admin.lastName] }) ||
                admin.email
              },\n\n${message}\n`,
            }),
          ),
      ]);
    } catch (error) {
      this.logger.warn(
        `Document validation review notification failed for run ${run.id}: ${errorText(error)}`,
      );
    }
  }

  private findOrgAdmins(orgId: string): Promise<User[]> {
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('role.slug IN (:...roles)', {
        roles: [Roles.ADMIN, Roles.SUPERADMIN],
      })
      .select(['user.id', 'user.email', 'user.firstName', 'user.lastName'])
      .getMany();
  }
}
