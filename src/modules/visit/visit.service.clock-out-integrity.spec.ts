import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';
import { Visit } from './entities/visit.entity';
import type { UpdateVisitDto } from './dto/update-visit.dto';

const VISIT_ID = '44444444-4444-4444-8444-444444444444';
const CLIENT_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';

type Mocked = Record<string, jest.Mock>;

/** Private surface exercised by these tests. */
type ClockOutInternals = {
  update: VisitService['update'];
  persistVisitWithCompletionDeductions: (
    visitId: string,
    payLoad: Record<string, unknown>,
    clientId: string,
    hours: {
      amount: number;
      month: string;
      poolBreakdown?: Record<string, number>;
      resetStaleFlag: boolean;
      allowOverflow: boolean;
    } | null,
    mileage: { amount: number; month: string } | null,
    actorUserId?: string,
  ) => Promise<{ hours: boolean; mileage: boolean }>;
  visitRepository: Mocked;
  orgRepository: Mocked;
  patientRepository: Mocked;
  shiftCarePlanService: Mocked;
  patientHoursService: Mocked;
  patientMilesService: Mocked;
  dataSource: Mocked;
  checkClientTimeOverlap: jest.Mock;
  projectBreakIntervals: jest.Mock;
  computePoolBreakdown: jest.Mock;
  activateQueuedVisits: jest.Mock;
  careSessionService: Mocked;
};

function runningVisit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: VISIT_ID,
    orgId: ORG_ID,
    clientId: CLIENT_ID,
    dspId: DSP_ID,
    status: SHIFT_STATUS.RUNNING,
    startedAt: new Date('2026-06-12T08:00:00Z'),
    endedAt: null,
    hoursSubtracted: false,
    mileageSubtracted: false,
    isAdminOnly: false,
    aiValidationStatus: null,
    aiValidatedAt: null,
    // Clock-in geo (reused as geo out) so the capture rules pass.
    latitude: 35.4676,
    longitude: -97.5164,
    ...overrides,
  } as unknown as Visit;
}

function clockOut(overrides: Partial<UpdateVisitDto> = {}): UpdateVisitDto {
  return {
    status: SHIFT_STATUS.COMPLETED,
    endedAt: new Date('2026-06-12T16:00:00Z'),
    // At least MIN_SHIFT_NOTES_LENGTH (60) characters, required at clock-out.
    notes:
      'Shift went well. Client was in good spirits and all planned supports were provided.',
    ...overrides,
  } as unknown as UpdateVisitDto;
}

function buildService(visit: Visit): ClockOutInternals {
  const service = Object.create(
    VisitService.prototype,
  ) as unknown as ClockOutInternals;

  const qb: Record<string, jest.Mock> = {};
  qb.where = jest.fn(() => qb);
  qb.getOne = jest.fn().mockResolvedValue(visit);

  const visitRepo = {
    update: jest.fn().mockResolvedValue(undefined),
  };
  const manager = {
    findOne: jest.fn().mockResolvedValue({ id: CLIENT_ID }),
    getRepository: jest.fn(() => visitRepo),
  };

  service.visitRepository = {
    createQueryBuilder: jest.fn(() => qb),
    update: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue(visit),
  };
  service.orgRepository = { findOne: jest.fn().mockResolvedValue(null) };
  service.patientRepository = { findOne: jest.fn().mockResolvedValue(null) };
  service.shiftCarePlanService = {
    assertRequiredItemsChecked: jest.fn().mockResolvedValue(undefined),
    countCarePlanItemsForVisit: jest.fn().mockResolvedValue(0),
  };
  service.patientHoursService = {
    hasClockInDeductionForVisit: jest.fn().mockResolvedValue(false),
    getBalanceForMonth: jest.fn().mockResolvedValue(100),
    applyClockInDeductionWithManager: jest.fn().mockResolvedValue(true),
  };
  service.patientMilesService = {
    getBalanceForMonth: jest.fn().mockResolvedValue(100),
    applyMileageDeductionWithManager: jest.fn().mockResolvedValue(true),
  };
  service.dataSource = {
    transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)),
  };
  service.checkClientTimeOverlap = jest
    .fn()
    .mockResolvedValue({ hasOverlap: false, overlapCount: 0 });
  service.projectBreakIntervals = jest.fn().mockResolvedValue([]);
  service.computePoolBreakdown = jest.fn().mockResolvedValue({});
  service.activateQueuedVisits = jest.fn().mockResolvedValue([]);
  service.careSessionService = { onVisitEnded: jest.fn() };
  return service;
}

describe('VisitService.update clock-out when hours are short (CRIT-BUG-03)', () => {
  it('returns 400 and leaves status, queue and ledger untouched', async () => {
    const service = buildService(runningVisit());
    // 8 billable hours against a 0.25 hour balance.
    service.patientHoursService.getBalanceForMonth.mockResolvedValue(0.25);

    await expect(
      service.update(VISIT_ID, clockOut(), { id: DSP_ID } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(service.visitRepository.update).not.toHaveBeenCalled();
    expect(service.dataSource.transaction).not.toHaveBeenCalled();
    expect(
      service.patientHoursService.applyClockInDeductionWithManager,
    ).not.toHaveBeenCalled();
    expect(service.activateQueuedVisits).not.toHaveBeenCalled();
    expect(service.careSessionService.onVisitEnded).not.toHaveBeenCalled();
  });

  it('returns 400 for a mileage overrun before anything is saved', async () => {
    const service = buildService(runningVisit({ mileageAmount: 40 } as never));
    service.patientMilesService.getBalanceForMonth.mockResolvedValue(5);

    await expect(
      service.update(VISIT_ID, clockOut(), { id: DSP_ID } as never),
    ).rejects.toThrow(/exceeds available miles/);

    expect(service.visitRepository.update).not.toHaveBeenCalled();
    expect(service.dataSource.transaction).not.toHaveBeenCalled();
    expect(service.activateQueuedVisits).not.toHaveBeenCalled();
  });
});

describe('VisitService.persistVisitWithCompletionDeductions', () => {
  const hours = {
    amount: 8,
    month: '2026-06',
    resetStaleFlag: false,
    allowOverflow: false,
  };

  it('writes the status and exactly one deduction in one transaction', async () => {
    const service = buildService(runningVisit());

    const applied = await service.persistVisitWithCompletionDeductions(
      VISIT_ID,
      { status: SHIFT_STATUS.COMPLETED },
      CLIENT_ID,
      hours,
      null,
      DSP_ID,
    );

    expect(applied).toEqual({ hours: true, mileage: false });
    expect(service.dataSource.transaction).toHaveBeenCalledTimes(1);
    // The status goes through the transaction manager, never the bare repo.
    expect(service.visitRepository.update).not.toHaveBeenCalled();
    expect(
      service.patientHoursService.applyClockInDeductionWithManager,
    ).toHaveBeenCalledTimes(1);
    expect(
      service.patientHoursService.applyClockInDeductionWithManager,
    ).toHaveBeenCalledWith(
      expect.anything(),
      CLIENT_ID,
      8,
      VISIT_ID,
      DSP_ID,
      '2026-06',
      undefined,
      { rejectIfExceedsBalance: true },
    );
  });

  it('lets forceSubmit overflow the balance and still deduct', async () => {
    const service = buildService(runningVisit());

    await service.persistVisitWithCompletionDeductions(
      VISIT_ID,
      { status: SHIFT_STATUS.COMPLETED },
      CLIENT_ID,
      { ...hours, allowOverflow: true },
      null,
    );

    expect(
      service.patientHoursService.applyClockInDeductionWithManager,
    ).toHaveBeenCalledWith(
      expect.anything(),
      CLIENT_ID,
      8,
      VISIT_ID,
      undefined,
      '2026-06',
      undefined,
      { rejectIfExceedsBalance: false },
    );
  });

  it('propagates a balance failure so the status write rolls back with it', async () => {
    const service = buildService(runningVisit());
    service.patientHoursService.applyClockInDeductionWithManager.mockRejectedValue(
      new BadRequestException('exceed available hours'),
    );

    await expect(
      service.persistVisitWithCompletionDeductions(
        VISIT_ID,
        { status: SHIFT_STATUS.COMPLETED },
        CLIENT_ID,
        hours,
        { amount: 10, month: '2026-06' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      service.patientMilesService.applyMileageDeductionWithManager,
    ).not.toHaveBeenCalled();
  });

  it('propagates a mileage failure the same way', async () => {
    const service = buildService(runningVisit());
    service.patientMilesService.applyMileageDeductionWithManager.mockRejectedValue(
      new BadRequestException('exceeds available miles'),
    );

    await expect(
      service.persistVisitWithCompletionDeductions(
        VISIT_ID,
        { status: SHIFT_STATUS.COMPLETED },
        CLIENT_ID,
        null,
        { amount: 10, month: '2026-06' },
      ),
    ).rejects.toThrow(/exceeds available miles/);
  });
});
