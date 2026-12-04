import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { ShiftEmergencyReportService } from './shift-emergency-report.service';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const VISIT = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const DSP = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const OTHER_DSP = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const PLAN_FALL = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';

describe('ShiftEmergencyReportService', () => {
  const reportRepo = {
    create: jest.fn((row: object) => row),
    save: jest.fn((row: object) => Promise.resolve({ id: 'report-1', ...row })),
    update: jest.fn(() => Promise.resolve(undefined)),
    findOneOrFail: jest.fn((opts: { where: { id: string } }) =>
      Promise.resolve({ id: opts.where.id, whatHappened: 'Client fell' }),
    ),
  };
  const visitRepo = {
    findOne: jest.fn(),
  };
  const patientRepo = { findOne: jest.fn() };
  const userRepo = { findOne: jest.fn() };
  const emergencyPlanService = {
    findFormPlansForClient: jest.fn(),
  };
  const actionItemService = {
    createEmergencyButtonAlert: jest.fn(() =>
      Promise.resolve({ id: 'action-1' }),
    ),
  };
  const shiftSummaryClient = {
    matchEmergencyPlan: jest.fn(),
  };

  let service: ShiftEmergencyReportService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ShiftEmergencyReportService(
      reportRepo as never,
      visitRepo as never,
      patientRepo as never,
      userRepo as never,
      emergencyPlanService as never,
      actionItemService as never,
      shiftSummaryClient as never,
    );
  });

  it('rejects missing org', async () => {
    await expect(
      service.create({ visitId: VISIT, whatHappened: 'Something' }, {
        id: DSP,
        org_id: null,
        role: Roles.DSP,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects blank whatHappened', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: VISIT,
      orgId: ORG,
      dspId: DSP,
      clientId: null,
    });
    await expect(
      service.create(
        { visitId: VISIT, whatHappened: '   ' },
        {
          id: DSP,
          org_id: ORG,
          role: Roles.DSP,
        },
      ),
    ).rejects.toThrow(/required/i);
  });

  it('forbids DSP writing another DSP shift', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: VISIT,
      orgId: ORG,
      dspId: OTHER_DSP,
      clientId: null,
    });
    await expect(
      service.create(
        { visitId: VISIT, whatHappened: 'Fall' },
        {
          id: DSP,
          org_id: ORG,
          role: Roles.DSP,
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('matches plan, logs event, and notifies staff', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: VISIT,
      orgId: ORG,
      dspId: DSP,
      clientId: 'client-1',
    });
    patientRepo.findOne.mockResolvedValue({
      firstName: 'John',
      lastName: 'Doe',
    });
    userRepo.findOne.mockResolvedValue({
      firstName: 'Alex',
      lastName: 'Smith',
    });
    emergencyPlanService.findFormPlansForClient.mockResolvedValue([
      {
        id: PLAN_FALL,
        name: 'Fall Back Emergency Plan',
        scope: 'GLOBAL',
        template: { id: 'tmpl-1', name: 'fall down stairs' },
        formSubmission: {
          id: 'sub-1',
          data: { steps: 'Keep still' },
          templateVersion: { version: 2, schema: {} },
        },
      },
    ]);
    shiftSummaryClient.matchEmergencyPlan.mockRejectedValue(new Error('down'));

    const result = await service.create(
      { visitId: VISIT, whatHappened: 'fell down the stairs' },
      { id: DSP, org_id: ORG, role: Roles.DSP },
    );

    expect(result.planMatched).toBe(true);
    expect(result.displayedPlan?.id).toBe(PLAN_FALL);
    expect(actionItemService.createEmergencyButtonAlert).toHaveBeenCalled();
    expect(reportRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        whatHappened: 'fell down the stairs',
        emergencyPlanId: PLAN_FALL,
      }),
    );
  });
});
