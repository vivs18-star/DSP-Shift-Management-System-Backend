import { BadGatewayException, BadRequestException } from '@nestjs/common';
import {
  CHECKLIST_JOB_MAX_ATTEMPTS,
  ClientChecklistJobRunner,
  MAX_CONCURRENT_CHECKLIST_JOBS,
  checklistJobErrorMessage,
} from './client-checklist-job.runner';
import { ClientChecklistJobStatus } from './entities/client-checklist-job.entity';

const RESULT = { suggestions: [], usage: {}, documentsUsed: [] };

function makeJob(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    orgId: 'org-1',
    clientId: 'client-1',
    fileId: 'file-1',
    requestedBy: 'user-1',
    status: ClientChecklistJobStatus.EXTRACTING,
    attempts: 1,
    ...overrides,
  };
}

describe('checklistJobErrorMessage', () => {
  it('passes through user-facing 4xx messages', () => {
    expect(
      checklistJobErrorMessage(new BadRequestException('No extractable text.')),
    ).toBe('No extractable text.');
  });

  it('hides server and upstream error details', () => {
    const generic =
      'Checklist suggestions could not be generated. Please try again.';
    expect(
      checklistJobErrorMessage(new BadGatewayException('upstream 502 body')),
    ).toBe(generic);
    expect(checklistJobErrorMessage(new Error('stack details'))).toBe(generic);
  });
});

describe('ClientChecklistJobRunner', () => {
  let claimAffected: number;
  let finishRaw: Array<{ deliver_in_background: boolean }>;
  const updateBuilders: Array<{ set: jest.Mock }> = [];

  const makeUpdateBuilder = () => {
    const builder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    builder.execute.mockImplementation(() => {
      const isFinish = builder.returning.mock.calls.length > 0;
      return Promise.resolve(
        isFinish
          ? { affected: 1, raw: finishRaw }
          : { affected: claimAffected },
      );
    });
    updateBuilders.push(builder);
    return builder;
  };

  const jobRepo = {
    createQueryBuilder: jest.fn(makeUpdateBuilder),
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const clientChecklistService = { run: jest.fn() };
  const notifier = { notifyFinished: jest.fn() };

  let runner: ClientChecklistJobRunner;

  beforeEach(() => {
    jest.clearAllMocks();
    updateBuilders.length = 0;
    claimAffected = 1;
    finishRaw = [{ deliver_in_background: false }];
    jobRepo.findOne.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(makeJob(where.id)),
    );
    jobRepo.find.mockResolvedValue([]);
    jobRepo.update.mockResolvedValue({ affected: 1 });
    clientChecklistService.run.mockResolvedValue(RESULT);
    notifier.notifyFinished.mockResolvedValue(undefined);
    runner = new ClientChecklistJobRunner(
      jobRepo as never,
      clientChecklistService as never,
      notifier as never,
      {} as never,
    );
  });

  const finishSets = (): Array<Record<string, unknown>> =>
    updateBuilders
      .map(
        (builder) =>
          (builder.set.mock.calls as Array<[Record<string, unknown>]>)[0]?.[0],
      )
      .filter((set) => set !== undefined && 'completedAt' in set);

  it('claims, runs, and completes a job without notifying inline requests', async () => {
    await runner.enqueue('job-1');

    expect(clientChecklistService.run).toHaveBeenCalledWith(
      { clientId: 'client-1', fileId: 'file-1' },
      'org-1',
      'user-1',
      expect.objectContaining({
        onOcrProgress: expect.any(Function),
        onGenerating: expect.any(Function),
      }),
    );
    expect(finishSets()).toEqual([
      expect.objectContaining({
        status: ClientChecklistJobStatus.COMPLETED,
        result: RESULT,
      }),
    ]);
    expect(notifier.notifyFinished).not.toHaveBeenCalled();
  });

  it('notifies once the job was handed off to background', async () => {
    finishRaw = [{ deliver_in_background: true }];
    await runner.enqueue('job-1');
    expect(notifier.notifyFinished).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'job-1' }),
    );
  });

  it('skips jobs another instance already claimed', async () => {
    claimAffected = 0;
    await runner.enqueue('job-1');
    expect(clientChecklistService.run).not.toHaveBeenCalled();
  });

  it('records a safe failure message', async () => {
    clientChecklistService.run.mockRejectedValue(
      new BadRequestException('Selected document has expired.'),
    );
    await runner.enqueue('job-1');
    expect(finishSets()).toEqual([
      expect.objectContaining({
        status: ClientChecklistJobStatus.FAILED,
        errorMessage: 'Selected document has expired.',
      }),
    ]);
  });

  it('moves the job to generating before the AI call', async () => {
    clientChecklistService.run.mockImplementation(
      async (
        _dto,
        _org,
        _user,
        hooks: { onGenerating: () => Promise<void> },
      ) => {
        await hooks.onGenerating();
        return RESULT;
      },
    );
    await runner.enqueue('job-1');
    expect(jobRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'job-1' }),
      expect.objectContaining({ status: ClientChecklistJobStatus.GENERATING }),
    );
  });

  it(`runs at most ${MAX_CONCURRENT_CHECKLIST_JOBS} jobs at once`, async () => {
    const releases: Array<() => void> = [];
    clientChecklistService.run.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve(RESULT));
        }),
    );

    const settled = ['a', 'b', 'c'].map((id) => runner.enqueue(id));
    await new Promise((resolve) => setImmediate(resolve));
    expect(clientChecklistService.run).toHaveBeenCalledTimes(
      MAX_CONCURRENT_CHECKLIST_JOBS,
    );

    releases.shift()?.();
    await settled[0];
    await new Promise((resolve) => setImmediate(resolve));
    expect(clientChecklistService.run).toHaveBeenCalledTimes(3);

    releases.forEach((release) => release());
    await Promise.all(settled);
  });

  it('requeues stale jobs that have attempts left', async () => {
    jobRepo.find
      .mockResolvedValueOnce([makeJob('stale-1', { attempts: 1 })])
      .mockResolvedValueOnce([]);
    await runner.sweep();
    expect(jobRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'stale-1' }),
      { status: ClientChecklistJobStatus.QUEUED, heartbeatAt: null },
    );
  });

  it('fails stale jobs that exhausted their attempts', async () => {
    jobRepo.find
      .mockResolvedValueOnce([
        makeJob('stale-2', { attempts: CHECKLIST_JOB_MAX_ATTEMPTS }),
      ])
      .mockResolvedValueOnce([]);
    await runner.sweep();
    expect(finishSets()).toEqual([
      expect.objectContaining({
        status: ClientChecklistJobStatus.FAILED,
        errorMessage: 'Checklist generation was interrupted. Please try again.',
      }),
    ]);
  });

  it('adopts queued jobs left behind by another instance', async () => {
    jobRepo.find
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeJob('orphan-1', { status: 'queued' })]);
    await runner.sweep();
    await new Promise((resolve) => setImmediate(resolve));
    expect(clientChecklistService.run).toHaveBeenCalledTimes(1);
  });

  it('flags background delivery only while the job is active', async () => {
    jobRepo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(runner.markDeliverInBackground('done-1')).resolves.toBe(false);
    await expect(runner.markDeliverInBackground('live-1')).resolves.toBe(true);
  });

  it('purges finished jobs past retention', async () => {
    jobRepo.delete.mockResolvedValue({ affected: 3 });
    await runner.purgeExpiredJobs();
    expect(jobRepo.delete).toHaveBeenCalledWith(
      expect.objectContaining({ createdAt: expect.anything() }),
    );
  });
});
