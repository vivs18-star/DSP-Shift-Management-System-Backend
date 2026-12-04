import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { OfflineBreakService } from './offline-break.service';
import {
  VISIT_TRACKING_LOG_CLIENT_REQUEST_UNIQUE_INDEX,
} from './offline-break.util';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';
const VISIT_ID = '33333333-3333-4333-8333-333333333333';
const REQ_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REQ_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const NOW = new Date('2026-01-01T12:00:00Z');
const dsp = {
  id: DSP_ID,
  org_id: ORG_ID,
  role: Roles.DSP,
} as AuthTokenPayload;

type Log = {
  id?: string;
  shiftId: string;
  status: string;
  timestamp: Date;
  clientRequestId?: string | null;
};

function build(options: { logs?: Log[]; visit?: Record<string, unknown> }) {
  const logs: Log[] = [...(options.logs ?? [])];
  const visitRepository = {
    findOne: jest.fn().mockResolvedValue({
      id: VISIT_ID,
      orgId: ORG_ID,
      dspId: DSP_ID,
      status: SHIFT_STATUS.RUNNING,
      startedAt: new Date('2026-01-01T08:00:00Z'),
      ...options.visit,
    }),
  };
  const trackingLogRepository = {
    findOne: jest.fn(
      ({ where }: { where: { clientRequestId: string } }) =>
        logs.find((log) => log.clientRequestId === where.clientRequestId) ??
        null,
    ),
    find: jest.fn(() => [...logs]),
    create: jest.fn((data: Log) => data),
    save: jest.fn((data: Log) => {
      const saved = { id: `log-${logs.length + 1}`, ...data };
      logs.push(saved);
      return Promise.resolve(saved);
    }),
  };
  const visitService = {
    refreshBreakIntervalsFromLogs: jest.fn().mockResolvedValue(undefined),
  };
  const service = new OfflineBreakService(
    visitRepository as never,
    trackingLogRepository as never,
    visitService as never,
  );
  return {
    service,
    logs,
    visitRepository,
    trackingLogRepository,
    visitService,
  };
}

describe('OfflineBreakService.recordBreakEvent', () => {
  it('records a queued break start at the time it was captured', async () => {
    const { service, logs, visitService } = build({});

    const receipt = await service.recordBreakEvent(
      VISIT_ID,
      {
        action: 'BREAK_START',
        clientRequestId: REQ_A,
        clientCapturedAt: '2026-01-01T10:00:00.000Z',
      },
      dsp,
      NOW,
    );

    expect(receipt).toMatchObject({
      syncStatus: 'synced',
      deduplicated: false,
      action: 'BREAK_START',
      clientRequestId: REQ_A,
      capturedAt: '2026-01-01T10:00:00.000Z',
      onBreak: true,
    });
    expect(logs).toHaveLength(1);
    expect(visitService.refreshBreakIntervalsFromLogs).toHaveBeenCalledWith(
      VISIT_ID,
    );
  });

  it('returns the original receipt when the same queued event is re-sent', async () => {
    const { service, logs, trackingLogRepository } = build({});
    const dto = {
      action: 'BREAK_START' as const,
      clientRequestId: REQ_A,
      clientCapturedAt: '2026-01-01T10:00:00.000Z',
    };

    const first = await service.recordBreakEvent(VISIT_ID, dto, dsp, NOW);
    const replay = await service.recordBreakEvent(VISIT_ID, dto, dsp, NOW);

    expect(replay).toMatchObject({
      syncStatus: 'synced',
      deduplicated: true,
      id: first.id,
      onBreak: true,
    });
    expect(logs).toHaveLength(1);
    expect(trackingLogRepository.save).toHaveBeenCalledTimes(1);
  });

  it('accepts a replay even after the shift has ended', async () => {
    const { service } = build({
      logs: [
        {
          id: 'log-1',
          shiftId: VISIT_ID,
          status: 'BREAK_END',
          timestamp: new Date('2026-01-01T10:15:00Z'),
          clientRequestId: REQ_B,
        },
      ],
      visit: { status: SHIFT_STATUS.COMPLETED },
    });

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_END', clientRequestId: REQ_B },
        dsp,
        NOW,
      ),
    ).resolves.toMatchObject({ deduplicated: true, id: 'log-1' });
  });

  it('rejects a reused clientRequestId for a different action', async () => {
    const { service } = build({
      logs: [
        {
          id: 'log-1',
          shiftId: VISIT_ID,
          status: 'BREAK_START',
          timestamp: new Date('2026-01-01T10:00:00Z'),
          clientRequestId: REQ_A,
        },
      ],
    });

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_END', clientRequestId: REQ_A },
        dsp,
        NOW,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a break end that arrives before its break start', async () => {
    const { service, logs } = build({});

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        {
          action: 'BREAK_END',
          clientRequestId: REQ_B,
          clientCapturedAt: '2026-01-01T10:15:00.000Z',
        },
        dsp,
        NOW,
      ),
    ).rejects.toThrow(/started before ending/);
    expect(logs).toHaveLength(0);
  });

  it('closes an open break with a break end', async () => {
    const { service } = build({
      logs: [
        {
          id: 'log-1',
          shiftId: VISIT_ID,
          status: 'BREAK_START',
          timestamp: new Date('2026-01-01T10:00:00Z'),
          clientRequestId: REQ_A,
        },
      ],
    });

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        {
          action: 'BREAK_END',
          clientRequestId: REQ_B,
          clientCapturedAt: '2026-01-01T10:15:00.000Z',
        },
        dsp,
        NOW,
      ),
    ).resolves.toMatchObject({ deduplicated: false, onBreak: false });
  });

  it('rejects new events on a shift that is not running', async () => {
    const { service } = build({ visit: { status: SHIFT_STATUS.COMPLETED } });

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_START', clientRequestId: REQ_A },
        dsp,
        NOW,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a capture time before clock-in or ahead of the server clock', async () => {
    const { service } = build({});

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_START', clientCapturedAt: '2026-01-01T07:00:00Z' },
        dsp,
        NOW,
      ),
    ).rejects.toThrow(/before the shift started/);
    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_START', clientCapturedAt: '2026-01-01T13:00:00Z' },
        dsp,
        NOW,
      ),
    ).rejects.toThrow(/future/);
  });

  it("forbids a DSP from recording breaks on someone else's shift", async () => {
    const { service } = build({ visit: { dspId: 'someone-else' } });

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        { action: 'BREAK_START' },
        dsp,
        NOW,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('answers as a duplicate when a concurrent upload won the unique index', async () => {
    const { service, trackingLogRepository } = build({});
    const winner = {
      id: 'log-winner',
      shiftId: VISIT_ID,
      status: 'BREAK_START',
      timestamp: new Date('2026-01-01T10:00:00Z'),
      clientRequestId: REQ_A,
    };
    trackingLogRepository.findOne
      .mockImplementationOnce(() => null)
      .mockImplementationOnce(() => winner);
    trackingLogRepository.save.mockRejectedValueOnce(
      new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('duplicate key'), {
          code: '23505',
          constraint: VISIT_TRACKING_LOG_CLIENT_REQUEST_UNIQUE_INDEX,
        }),
      ),
    );

    await expect(
      service.recordBreakEvent(
        VISIT_ID,
        {
          action: 'BREAK_START',
          clientRequestId: REQ_A,
          clientCapturedAt: '2026-01-01T10:00:00Z',
        },
        dsp,
        NOW,
      ),
    ).resolves.toMatchObject({ deduplicated: true, id: 'log-winner' });
  });
});
