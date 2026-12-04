import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { NotificatinEvent } from '@modules/notification/types';
import {
  DocumentValidationFlaggedBy,
  DocumentValidationReviewDecision,
  DocumentValidationReviewStatus,
  DocumentValidationRunKind,
  DocumentValidationRunStatus,
  DocumentValidationVerdict,
} from './document-validation.types';
import {
  DocumentValidationService,
  aiVerdictNeedsReview,
  resolveFileCategory,
  selectAuditSample,
} from './document-validation.service';
import { DocumentValidationFinding } from './entities/document-validation-finding.entity';
import { DocumentValidationRun } from './entities/document-validation-run.entity';

const ORG = '11111111-1111-1111-1111-111111111111';

function makeRun(
  kind: DocumentValidationRunKind = DocumentValidationRunKind.BOT,
): DocumentValidationRun {
  return {
    id: 'run-1',
    orgId: ORG,
    kind,
    status: DocumentValidationRunStatus.RUNNING,
    triggeredBy: null,
    windowStart: null,
    filesChecked: 0,
    flaggedCount: 0,
    agreementCount: 0,
    errorCount: 0,
    errorMessage: null,
    startedAt: new Date(),
    completedAt: null,
    createdAt: new Date(),
  };
}

function makeFile(overrides: Partial<FileRecord>): FileRecord {
  return {
    id: 'file-1',
    orgId: ORG,
    originalFilename: 'file.pdf',
    mimeType: 'application/pdf',
    documentType: null,
    clientFileType: null,
    clientFileTypeId: null,
    tags: [],
    isCurrent: true,
    ...overrides,
  } as FileRecord;
}

function makeFinding(
  overrides: Partial<DocumentValidationFinding>,
): DocumentValidationFinding {
  return {
    id: 'finding-1',
    orgId: ORG,
    runId: 'run-0',
    fileId: 'file-1',
    category: 'ISP',
    originalFilename: 'John_ISP.pdf',
    mimeType: 'application/pdf',
    fileTags: [],
    botVerdict: DocumentValidationVerdict.MATCH,
    botConfidence: 0.9,
    botReason: 'reason',
    suggestedCategory: null,
    aiVerdict: null,
    aiReason: null,
    aiError: null,
    aiRunId: null,
    aiCheckedAt: null,
    reviewStatus: DocumentValidationReviewStatus.NOT_REQUIRED,
    flaggedBy: null,
    reviewedBy: null,
    reviewedAt: null,
    reviewNotes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('document validation helpers', () => {
  it('prefers the client file type name and skips generic categories', () => {
    expect(
      resolveFileCategory(
        makeFile({
          documentType: 'Other',
          clientFileType: { name: 'ISP' } as FileRecord['clientFileType'],
        }),
      ),
    ).toBe('ISP');
    expect(resolveFileCategory(makeFile({ documentType: 'Other' }))).toBeNull();
    expect(resolveFileCategory(makeFile({ documentType: null }))).toBeNull();
  });

  it('sends AI disagreements involving a mismatch to review', () => {
    const { MATCH, MISMATCH, UNCERTAIN } = DocumentValidationVerdict;
    expect(aiVerdictNeedsReview(MATCH, MATCH)).toBe(false);
    expect(aiVerdictNeedsReview(MATCH, MISMATCH)).toBe(true);
    expect(aiVerdictNeedsReview(MISMATCH, MATCH)).toBe(true);
    expect(aiVerdictNeedsReview(UNCERTAIN, MATCH)).toBe(false);
  });

  it('samples flagged and matched verdicts', () => {
    const { MATCH, MISMATCH } = DocumentValidationVerdict;
    const candidates = [
      { id: 1, botVerdict: MATCH },
      { id: 2, botVerdict: MATCH },
      { id: 3, botVerdict: MATCH },
      { id: 4, botVerdict: MISMATCH },
    ];
    const sample = selectAuditSample(candidates, 3);
    expect(sample.map((c) => c.id)).toEqual([4, 1, 2]);
    expect(selectAuditSample(candidates, 0)).toEqual([]);
  });
});

describe('DocumentValidationService', () => {
  const fileRepository = { find: jest.fn() };
  const runRepository = {
    save: jest.fn((run: DocumentValidationRun) => Promise.resolve(run)),
    create: jest.fn((run: Partial<DocumentValidationRun>) => run),
  };
  const findingRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    findAndCount: jest.fn(),
    create: jest.fn((f: Partial<DocumentValidationFinding>) => f),
    save: jest.fn((f: unknown) => Promise.resolve(f)),
  };
  const organizationRepository = { find: jest.fn() };
  const queryBuilder = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };
  const userRepository = { createQueryBuilder: jest.fn(() => queryBuilder) };
  const aiReviewer = { isConfigured: jest.fn(), review: jest.fn() };
  const notificationService = { saveAndEmitBulkNotifications: jest.fn() };
  const mailService = { sendRawMail: jest.fn() };
  const configService = { get: jest.fn() };

  let service: DocumentValidationService;

  beforeEach(() => {
    jest.clearAllMocks();
    findingRepository.find.mockResolvedValue([]);
    queryBuilder.getMany.mockResolvedValue([
      { id: 'admin-1', email: 'admin@example.com', firstName: 'Ada' },
    ]);
    notificationService.saveAndEmitBulkNotifications.mockResolvedValue([]);
    mailService.sendRawMail.mockResolvedValue('ok');
    configService.get.mockReturnValue(undefined);
    service = new DocumentValidationService(
      fileRepository as never,
      runRepository as never,
      findingRepository as never,
      organizationRepository as never,
      userRepository as never,
      aiReviewer as never,
      notificationService as never,
      mailService as never,
      configService as never,
    );
  });

  describe('weekly bot', () => {
    it('records verdicts, flags mismatches and notifies admins', async () => {
      fileRepository.find.mockResolvedValue([
        makeFile({
          id: 'good',
          originalFilename: 'John_ISP.pdf',
          documentType: 'ISP',
        }),
        makeFile({
          id: 'bad',
          originalFilename: 'MedicationList.pdf',
          documentType: 'ISP',
        }),
        makeFile({ id: 'generic', documentType: 'Other' }),
      ]);

      const run = await service.executeBotRun(makeRun(), new Date(0));

      const saved = findingRepository.save.mock
        .calls[0][0] as DocumentValidationFinding[];
      expect(saved).toHaveLength(2);
      const bad = saved.find((f) => f.fileId === 'bad');
      expect(bad).toMatchObject({
        botVerdict: DocumentValidationVerdict.MISMATCH,
        reviewStatus: DocumentValidationReviewStatus.PENDING_REVIEW,
        flaggedBy: DocumentValidationFlaggedBy.BOT,
      });
      expect(saved.find((f) => f.fileId === 'good')?.reviewStatus).toBe(
        DocumentValidationReviewStatus.NOT_REQUIRED,
      );
      expect(run).toMatchObject({
        status: DocumentValidationRunStatus.COMPLETED,
        filesChecked: 2,
        flaggedCount: 1,
      });
      expect(
        notificationService.saveAndEmitBulkNotifications,
      ).toHaveBeenCalledWith([
        expect.objectContaining({
          userId: 'admin-1',
          event: NotificatinEvent.DOCUMENT_VALIDATION_REVIEW,
        }),
      ]);
      expect(mailService.sendRawMail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'admin@example.com' }),
      );
    });

    it('skips files already checked under the same category', async () => {
      fileRepository.find.mockResolvedValue([
        makeFile({
          id: 'bad',
          originalFilename: 'meds.pdf',
          documentType: 'ISP',
        }),
      ]);
      findingRepository.find.mockResolvedValue([
        { fileId: 'bad', category: 'ISP' },
      ]);

      const run = await service.executeBotRun(makeRun(), null);

      expect(findingRepository.save).not.toHaveBeenCalled();
      expect(run.filesChecked).toBe(0);
      expect(
        notificationService.saveAndEmitBulkNotifications,
      ).not.toHaveBeenCalled();
    });

    it('marks the run failed and tells admins when it crashes', async () => {
      fileRepository.find.mockRejectedValue(new Error('db down'));

      const run = await service.executeBotRun(makeRun(), null);

      expect(run.status).toBe(DocumentValidationRunStatus.FAILED);
      expect(run.errorMessage).toBe('db down');
      expect(
        notificationService.saveAndEmitBulkNotifications,
      ).toHaveBeenCalled();
    });
  });

  describe('monthly AI audit', () => {
    it('is skipped when no AI provider is configured', async () => {
      aiReviewer.isConfigured.mockReturnValue(false);

      const run = await service.executeAiAudit(
        makeRun(DocumentValidationRunKind.AI_AUDIT),
        new Date(0),
        10,
      );

      expect(run.status).toBe(DocumentValidationRunStatus.SKIPPED);
      expect(aiReviewer.review).not.toHaveBeenCalled();
    });

    it('sends findings the AI disagrees with to human review', async () => {
      aiReviewer.isConfigured.mockReturnValue(true);
      findingRepository.find.mockResolvedValue([
        makeFinding({ id: 'agree' }),
        makeFinding({ id: 'disagree', fileId: 'file-2' }),
      ]);
      aiReviewer.review
        .mockResolvedValueOnce({
          verdict: DocumentValidationVerdict.MATCH,
          reason: 'fine',
        })
        .mockResolvedValueOnce({
          verdict: DocumentValidationVerdict.MISMATCH,
          reason: 'this is a medication list',
        });

      const run = await service.executeAiAudit(
        makeRun(DocumentValidationRunKind.AI_AUDIT),
        new Date(0),
        10,
      );

      const savedFindings = findingRepository.save.mock.calls.map(
        (call) => call[0] as DocumentValidationFinding,
      );
      expect(savedFindings.find((f) => f.id === 'disagree')).toMatchObject({
        aiVerdict: DocumentValidationVerdict.MISMATCH,
        reviewStatus: DocumentValidationReviewStatus.PENDING_REVIEW,
        flaggedBy: DocumentValidationFlaggedBy.AI,
      });
      expect(savedFindings.find((f) => f.id === 'agree')?.reviewStatus).toBe(
        DocumentValidationReviewStatus.NOT_REQUIRED,
      );
      expect(run).toMatchObject({
        status: DocumentValidationRunStatus.COMPLETED,
        filesChecked: 2,
        agreementCount: 1,
        flaggedCount: 1,
      });
      expect(
        notificationService.saveAndEmitBulkNotifications,
      ).toHaveBeenCalled();
    });

    it('records AI errors and sends them to human review', async () => {
      aiReviewer.isConfigured.mockReturnValue(true);
      findingRepository.find.mockResolvedValue([makeFinding({})]);
      aiReviewer.review.mockRejectedValue(new Error('AI provider timed out'));

      const run = await service.executeAiAudit(
        makeRun(DocumentValidationRunKind.AI_AUDIT),
        new Date(0),
        10,
      );

      const saved = findingRepository.save.mock
        .calls[0][0] as DocumentValidationFinding;
      expect(saved.aiError).toBe('AI provider timed out');
      expect(saved.aiCheckedAt).toBeNull();
      expect(run.errorCount).toBe(1);
      expect(
        notificationService.saveAndEmitBulkNotifications,
      ).toHaveBeenCalled();
    });
  });

  describe('human review', () => {
    it('records the reviewer decision on a pending finding', async () => {
      findingRepository.findOne.mockResolvedValue(
        makeFinding({
          reviewStatus: DocumentValidationReviewStatus.PENDING_REVIEW,
        }),
      );

      const result = await service.reviewFinding('finding-1', ORG, 'admin-1', {
        decision: DocumentValidationReviewDecision.DISMISSED,
        notes: ' looks right ',
      });

      expect(result.data).toMatchObject({
        reviewStatus: DocumentValidationReviewStatus.DISMISSED,
        reviewedBy: 'admin-1',
        reviewNotes: 'looks right',
      });
    });

    it('rejects findings that are not pending', async () => {
      findingRepository.findOne.mockResolvedValue(makeFinding({}));
      await expect(
        service.reviewFinding('finding-1', ORG, 'admin-1', {
          decision: DocumentValidationReviewDecision.CONFIRMED_MISMATCH,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('404s for findings outside the org', async () => {
      findingRepository.findOne.mockResolvedValue(null);
      await expect(
        service.reviewFinding('finding-1', ORG, 'admin-1', {
          decision: DocumentValidationReviewDecision.DISMISSED,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
