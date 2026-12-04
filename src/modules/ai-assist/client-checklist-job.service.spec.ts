import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  ClientChecklistJobService,
  SYNC_MAX_TEXT_CHARS,
  SYNC_WAIT_MS,
  shouldRunInBackground,
} from './client-checklist-job.service';
import { ClientChecklistJobStatus } from './entities/client-checklist-job.entity';

const ORG = 'org-1';
const USER = 'user-1';
const OTHER_USER = 'user-2';
const CLIENT_ID = '11111111-1111-1111-1111-111111111111';
const FILE_ID = '22222222-2222-2222-2222-222222222222';
const JOB_ID = '33333333-3333-3333-3333-333333333333';
const DTO = { clientId: CLIENT_ID, fileId: FILE_ID };

const RESULT = {
  suggestions: [{ label: 'Weekly outing' }],
  usage: { total_tokens: 10 },
  documentsUsed: [],
};

function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    orgId: ORG,
    clientId: CLIENT_ID,
    fileId: FILE_ID,
    filename: 'isp.pdf',
    requestedBy: USER,
    notifyUserIds: [],
    status: ClientChecklistJobStatus.QUEUED,
    deliverInBackground: false,
    processedPages: 0,
    totalPages: 0,
    result: null,
    errorMessage: null,
    createdAt: new Date('2026-10-27T10:00:00Z'),
    completedAt: null,
    reviewedAt: null,
    ...overrides,
  };
}

function inspection(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'pdf',
    totalPages: 4,
    scannedPages: 0,
    textChars: 2_000,
    ...overrides,
  };
}

describe('shouldRunInBackground', () => {
  it('runs inline for small text documents and unreadable probes', () => {
    expect(shouldRunInBackground(inspection() as never)).toBe(false);
    expect(shouldRunInBackground(null)).toBe(false);
  });

  it('runs in background when any page needs OCR', () => {
    expect(
      shouldRunInBackground(inspection({ scannedPages: 1 }) as never),
    ).toBe(true);
  });

  it('runs in background for large text documents', () => {
    expect(
      shouldRunInBackground(
        inspection({ textChars: SYNC_MAX_TEXT_CHARS + 1 }) as never,
      ),
    ).toBe(true);
  });
});

describe('ClientChecklistJobService', () => {
  const queryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    setParameter: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
    getMany: jest.fn().mockResolvedValue([]),
  };
  const jobRepo = {
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
    create: jest.fn((value: unknown) => value),
    save: jest.fn(),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };
  const patientRepo = {
    find: jest
      .fn()
      .mockResolvedValue([{ id: CLIENT_ID, firstName: 'Ada', lastName: 'C' }]),
  };
  const clientChecklistService = {
    loadSource: jest.fn(),
    inspectSource: jest.fn(),
  };
  const runner = {
    enqueue: jest.fn(),
    markDeliverInBackground: jest.fn(),
  };

  const service = new ClientChecklistJobService(
    jobRepo as never,
    patientRepo as never,
    clientChecklistService as never,
    runner as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    clientChecklistService.loadSource.mockResolvedValue({
      client: { id: CLIENT_ID },
      file: { id: FILE_ID, originalFilename: 'isp.pdf' },
      category: 'ISP',
    });
    clientChecklistService.inspectSource.mockResolvedValue(inspection());
    jobRepo.findOne.mockResolvedValue(null);
    jobRepo.save.mockImplementation((value: Record<string, unknown>) =>
      Promise.resolve(makeJob(value)),
    );
    runner.enqueue.mockResolvedValue(undefined);
    runner.markDeliverInBackground.mockResolvedValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('validates the source before creating any job', async () => {
    clientChecklistService.loadSource.mockRejectedValue(
      new NotFoundException('Client not found.'),
    );
    await expect(service.generate(DTO, ORG, USER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(jobRepo.save).not.toHaveBeenCalled();
  });

  it('returns results inline when a small document finishes in time', async () => {
    jobRepo.findOneOrFail.mockResolvedValue(
      makeJob({ status: ClientChecklistJobStatus.COMPLETED, result: RESULT }),
    );

    const response = await service.generate(DTO, ORG, USER);

    expect(jobRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        deliverInBackground: false,
        requestedBy: USER,
      }),
    );
    expect(runner.enqueue).toHaveBeenCalledWith(JOB_ID);
    expect(jobRepo.update).toHaveBeenCalledWith(
      { id: JOB_ID },
      { reviewedAt: expect.any(Date) },
    );
    expect(response.data).toEqual(
      expect.objectContaining({
        mode: 'completed',
        job: expect.objectContaining({
          id: JOB_ID,
          clientName: 'Ada C',
          suggestionCount: 1,
          result: RESULT,
        }),
      }),
    );
  });

  it('surfaces inline failures as a bad request', async () => {
    jobRepo.findOneOrFail.mockResolvedValue(
      makeJob({
        status: ClientChecklistJobStatus.FAILED,
        errorMessage: 'No extractable text from the selected document.',
      }),
    );
    await expect(service.generate(DTO, ORG, USER)).rejects.toThrow(
      new BadRequestException(
        'No extractable text from the selected document.',
      ),
    );
  });

  it('queues scanned documents immediately without waiting', async () => {
    clientChecklistService.inspectSource.mockResolvedValue(
      inspection({ scannedPages: 12 }),
    );
    runner.enqueue.mockReturnValue(new Promise(() => undefined));

    const response = await service.generate(DTO, ORG, USER);

    expect(jobRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ deliverInBackground: true, totalPages: 12 }),
    );
    expect(response.data).toEqual(expect.objectContaining({ mode: 'queued' }));
    expect(runner.markDeliverInBackground).not.toHaveBeenCalled();
  });

  it('hands off to background when the inline wait expires', async () => {
    jest.useFakeTimers();
    runner.enqueue.mockReturnValue(new Promise(() => undefined));
    runner.markDeliverInBackground.mockResolvedValue(true);
    jobRepo.findOneOrFail.mockResolvedValue(
      makeJob({ status: ClientChecklistJobStatus.GENERATING }),
    );

    const pending = service.generate(DTO, ORG, USER);
    await jest.advanceTimersByTimeAsync(SYNC_WAIT_MS);
    const response = await pending;

    expect(runner.markDeliverInBackground).toHaveBeenCalledWith(JOB_ID);
    expect(response.data).toEqual(
      expect.objectContaining({
        mode: 'queued',
        job: expect.not.objectContaining({ result: expect.anything() }),
      }),
    );
  });

  it('joins a running job for the same document instead of starting another', async () => {
    const running = makeJob({
      requestedBy: OTHER_USER,
      status: ClientChecklistJobStatus.EXTRACTING,
    });
    jobRepo.findOne.mockResolvedValue(running);
    jobRepo.findOneOrFail.mockResolvedValue({
      ...running,
      notifyUserIds: [USER],
    });

    const response = await service.generate(DTO, ORG, USER);

    expect(clientChecklistService.inspectSource).not.toHaveBeenCalled();
    expect(jobRepo.save).not.toHaveBeenCalled();
    expect(queryBuilder.setParameter).toHaveBeenCalledWith('userId', USER);
    expect(runner.markDeliverInBackground).toHaveBeenCalledWith(JOB_ID);
    expect(response.data).toEqual(expect.objectContaining({ mode: 'queued' }));
  });

  it('does not re-add the requester when they repeat their own request', async () => {
    const running = makeJob({ status: ClientChecklistJobStatus.EXTRACTING });
    jobRepo.findOne.mockResolvedValue(running);
    jobRepo.findOneOrFail.mockResolvedValue(running);

    await service.generate(DTO, ORG, USER);

    expect(queryBuilder.execute).not.toHaveBeenCalled();
  });

  it('falls back to the concurrent job when the unique index rejects the insert', async () => {
    const winner = makeJob({
      requestedBy: OTHER_USER,
      status: ClientChecklistJobStatus.QUEUED,
    });
    jobRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    jobRepo.save.mockRejectedValue({ code: '23505' });
    jobRepo.findOneOrFail.mockResolvedValue(winner);

    const response = await service.generate(DTO, ORG, USER);

    expect(runner.enqueue).not.toHaveBeenCalled();
    expect(response.data).toEqual(expect.objectContaining({ mode: 'queued' }));
  });

  it('scopes the tray list to jobs the user requested or joined', async () => {
    await service.listActive(ORG, USER);
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      '(job.requested_by = :userId OR :userId = ANY(job.notify_user_ids))',
      { userId: USER },
    );
  });

  it('returns 404 for jobs outside the organization', async () => {
    await expect(service.getJob(JOB_ID, 'org-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(jobRepo.findOne).toHaveBeenCalledWith({
      where: { id: JOB_ID, orgId: 'org-2' },
    });
  });

  it('returns null when no recent job exists for the document', async () => {
    const response = await service.getLatest(ORG, CLIENT_ID, FILE_ID);
    expect(response.data).toBeNull();
  });

  it('only marks finished jobs as reviewed', async () => {
    jobRepo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(service.markReviewed(JOB_ID, ORG)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
