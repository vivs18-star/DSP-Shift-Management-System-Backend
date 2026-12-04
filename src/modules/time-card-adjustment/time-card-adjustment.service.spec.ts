import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TimeCardAdjustmentService } from './time-card-adjustment.service';
import { TimeCardAdjustmentRequestSource } from './entities/time-card-adjustment-request-source.enum';
import { TimeCardAdjustmentStatus } from './entities/time-card-adjustment-status.enum';
import { TimeCardAdjustmentField } from './entities/time-card-adjustment-field.enum';
import { Roles, SHIFT_STATUS } from '@common/constants';

describe('TimeCardAdjustmentService — clock-out time change', () => {
  const requestRepository = {
    findOne: jest.fn(),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    create: jest.fn((value) => value),
    save: jest.fn(),
    find: jest.fn(),
  };
  const visitRepository = {
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const userRepository = {
    findOne: jest.fn(),
  };
  const visitService = {
    applyTimeCardAdjustmentUpdate: jest.fn(),
  };
  const actionItemService = {
    createClockoutTimeChangeTask: jest.fn(),
    resolveClockoutTimeChangeTask: jest.fn(),
  };
  const auditLogsService = {
    log: jest.fn(),
  };

  const service = new TimeCardAdjustmentService(
    requestRepository as never,
    visitRepository as never,
    userRepository as never,
    {} as never,
    {} as never,
    visitService as never,
    {} as never,
    auditLogsService as never,
    actionItemService as never,
  );

  const dspUser = {
    id: 'dsp-1',
    org_id: 'org-1',
    role: Roles.DSP,
  };

  const adminUser = {
    id: 'admin-1',
    org_id: 'org-1',
    role: Roles.ADMIN,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects non-DSP users creating clock-out time change requests', async () => {
    await expect(
      service.createClockOutTimeChangeRequest(
        {
          visitId: 'visit-1',
          requestedEndedAt: new Date().toISOString(),
          timeChangeReason: 'Forgot to clock out at the end of shift',
        },
        adminUser as never,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects requested clock-out time before clock-in', async () => {
    visitRepository.findOne.mockResolvedValue({
      id: 'visit-1',
      status: SHIFT_STATUS.COMPLETED,
      startedAt: new Date('2026-08-20T18:00:00.000Z'),
      endedAt: new Date('2026-08-20T20:00:00.000Z'),
      patient: { firstName: 'Jane', lastName: 'Doe' },
    });
    requestRepository.findOne.mockResolvedValue(null);

    await expect(
      service.createClockOutTimeChangeRequest(
        {
          visitId: 'visit-1',
          requestedEndedAt: '2026-08-20T17:30:00.000Z',
          timeChangeReason: 'Forgot to clock out at the end of shift',
        },
        dspUser as never,
      ),
    ).rejects.toThrow(
      'Requested clock-out time cannot be before clock-in time.',
    );
  });

  it('creates a clock-out request and Action Center task', async () => {
    const visit = {
      id: 'visit-1',
      dspId: 'dsp-1',
      clientId: 'client-1',
      status: SHIFT_STATUS.COMPLETED,
      startedAt: new Date('2026-08-20T10:00:00.000Z'),
      endedAt: new Date('2026-08-20T18:00:00.000Z'),
      patient: { firstName: 'Jane', lastName: 'Doe' },
    };
    visitRepository.findOne.mockResolvedValue(visit);
    requestRepository.findOne.mockResolvedValue(null);
    requestRepository.save.mockResolvedValue({
      id: 'req-1',
      visitId: visit.id,
    });
    userRepository.findOne.mockResolvedValue({
      firstName: 'Meet',
      lastName: 'DSP',
    });

    const requestedEndedAt = new Date(Date.now() - 60_000).toISOString();

    const result = await service.createClockOutTimeChangeRequest(
      {
        visitId: visit.id,
        requestedEndedAt,
        timeChangeReason: 'Forgot to clock out at the end of shift',
      },
      dspUser,
    );

    expect(result.data?.id).toBe('req-1');
    expect(actionItemService.createClockoutTimeChangeTask).toHaveBeenCalledWith(
      expect.objectContaining({
        adjustmentRequestId: 'req-1',
        visitId: visit.id,
      }),
    );
  });

  it('approves with endedAt-only update and sets endedAtEditedAt', async () => {
    const request = {
      id: 'req-1',
      visitId: 'visit-1',
      orgId: 'org-1',
      requestSource: TimeCardAdjustmentRequestSource.CLOCK_OUT,
      status: TimeCardAdjustmentStatus.PENDING,
      requestedValue: { endedAt: '2026-08-20T17:30:00.000Z' },
    };
    requestRepository.findOne.mockResolvedValue(request);
    visitRepository.findOne.mockResolvedValue({
      id: 'visit-1',
      startedAt: new Date('2026-08-20T10:00:00.000Z'),
      endedAt: new Date('2026-08-20T18:00:00.000Z'),
    });
    requestRepository.save.mockResolvedValue(request);

    await service.approveFromActionCenter(
      'req-1',
      { approvedEndedAt: '2026-08-20T12:00:00.000Z' },
      adminUser,
    );

    expect(visitService.applyTimeCardAdjustmentUpdate).toHaveBeenCalledWith(
      'visit-1',
      { endedAt: new Date('2026-08-20T12:00:00.000Z') },
      'admin-1',
    );
    expect(visitRepository.update).toHaveBeenCalledWith(
      { id: 'visit-1' },
      expect.objectContaining({ endedAtEditedAt: expect.any(Date) }),
    );
    expect(
      actionItemService.resolveClockoutTimeChangeTask,
    ).toHaveBeenCalledWith('req-1', 'APPROVED', 'admin-1');
  });

  it('rejects invalid manual request source on approve', async () => {
    requestRepository.findOne.mockResolvedValue({
      id: 'req-1',
      orgId: 'org-1',
      requestSource: TimeCardAdjustmentRequestSource.MANUAL,
      status: TimeCardAdjustmentStatus.PENDING,
      fieldToChange: TimeCardAdjustmentField.END_TIME,
    });

    await expect(
      service.approveFromActionCenter('req-1', {}, adminUser as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('TimeCardAdjustmentService — resolve token org scoping', () => {
  const requestRepository = { findOne: jest.fn(), save: jest.fn() };
  const hardCodedConfigRepository = { findOne: jest.fn() };
  const visitService = { applyTimeCardAdjustmentUpdate: jest.fn() };
  const auditLogsService = { log: jest.fn() };

  const service = new TimeCardAdjustmentService(
    requestRepository as never,
    { findOne: jest.fn() } as never,
    { findOne: jest.fn() } as never,
    hardCodedConfigRepository as never,
    {} as never,
    visitService as never,
    {} as never,
    auditLogsService as never,
    {} as never,
  );

  const resolver = {
    id: 'resolver-1',
    org_id: 'org-1',
    role: Roles.CARE_COORDINATOR,
  };
  const denial = { denialReason: 'Not supported by the visit record' };

  const pendingRequestIn = (orgId: string) => ({
    id: 'req-1',
    orgId,
    visitId: 'visit-1',
    requestedByUserId: 'dsp-1',
    status: TimeCardAdjustmentStatus.PENDING,
    fieldToChange: TimeCardAdjustmentField.NOTES,
    requestedValue: { notes: 'Corrected note' },
    tokenExpiresAt: new Date(Date.now() + 60_000),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    hardCodedConfigRepository.findOne.mockResolvedValue({
      manualUserIds: [resolver.id],
    });
  });

  it.each([
    ['getResolveDetails', () => service.getResolveDetails('t', resolver)],
    ['deny', () => service.deny('t', denial, resolver)],
    ['implement', () => service.implement('t', resolver)],
  ])('%s rejects a token from another org', async (_handler, call) => {
    requestRepository.findOne.mockResolvedValue(pendingRequestIn('org-2'));

    await expect(call()).rejects.toBeInstanceOf(NotFoundException);

    expect(requestRepository.save).not.toHaveBeenCalled();
    expect(visitService.applyTimeCardAdjustmentUpdate).not.toHaveBeenCalled();
  });

  it('rejects a session that has no org', async () => {
    requestRepository.findOne.mockResolvedValue(pendingRequestIn('org-1'));

    await expect(
      service.deny('t', denial, { ...resolver, org_id: undefined }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(requestRepository.save).not.toHaveBeenCalled();
  });

  it('denies a token from the resolver org', async () => {
    requestRepository.findOne.mockResolvedValue(pendingRequestIn('org-1'));

    await service.deny('t', denial, resolver);

    expect(requestRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: TimeCardAdjustmentStatus.DENIED,
        resolvedByUserId: resolver.id,
      }),
    );
  });
});
