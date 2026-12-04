import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import { VisitService } from './visit.service';
import { MileageReviewStatus, Visit } from './entities/visit.entity';

const VISIT_ID = 'd50d13f5-87ac-4608-ae41-9cc572d56ab9';
const VALID_ID = '6a1f4a2e-4b0e-4c43-9a0e-0b0c5d6a7e8f';
const LONG_NOTES =
  'Assisted client with breakfast, medication reminders, a short walk and light housekeeping today.';

type ExportHarness = {
  exportBillingTimesheets: VisitService['exportBillingTimesheets'];
  approveVisit: VisitService['approveVisit'];
  getBillingReport: VisitService['getBillingReport'];
  visitRepository: { find: jest.Mock; findOne?: jest.Mock };
  timeCardAdjustmentRequestRepository: { find: jest.Mock };
  getVisitExportHistoryMap: jest.Mock;
  createBillingExportRecord: jest.Mock;
};

function readyVisit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: VALID_ID,
    orgId: 'org-1',
    status: SHIFT_STATUS.APPROVED,
    dspId: 'dsp-1',
    clientId: 'client-1',
    startedAt: new Date('2026-10-21T16:00:00.000Z'),
    endedAt: new Date('2026-10-21T18:00:00.000Z'),
    notes: LONG_NOTES,
    latitude: 25.495017,
    longitude: 80.373624,
    mileageAmount: null,
    mileageReviewStatus: null,
    shiftLogHistory: [
      {
        status: 'START',
        latitude: '25.495017',
        longitude: '80.373624',
        timestamp: new Date('2026-10-21T16:00:00.000Z'),
      },
      {
        status: 'END',
        latitude: '25.494946',
        longitude: '80.373605',
        timestamp: new Date('2026-10-21T18:00:00.000Z'),
      },
    ],
    dsp: { firstName: 'Test', lastName: 'DSP 4' },
    patient: { firstName: 'Test', lastName: 'Mary Smith' },
    ...overrides,
  } as unknown as Visit;
}

/** The Doris PersonaTest timesheet from the issue: approved, no GPS, short notes. */
function flaggedVisit(overrides: Partial<Visit> = {}): Visit {
  return readyVisit({
    id: VISIT_ID,
    startedAt: new Date('2026-10-31T16:00:00.000Z'),
    endedAt: new Date('2026-11-01T00:00:00.000Z'),
    notes: 'AUTOTEST fabricated 8h. Not a real shift.',
    latitude: null as unknown as number,
    longitude: null as unknown as number,
    shiftLogHistory: [],
    dsp: { firstName: 'Doris', lastName: 'PersonaTest' },
    ...overrides,
  } as unknown as Partial<Visit>);
}

function buildService(visits: Visit[]): ExportHarness {
  const service = Object.create(VisitService.prototype) as ExportHarness;
  service.visitRepository = {
    find: jest.fn().mockResolvedValue(visits),
  };
  service.timeCardAdjustmentRequestRepository = {
    find: jest.fn().mockResolvedValue([]),
  };
  service.getVisitExportHistoryMap = jest.fn().mockResolvedValue(new Map());
  service.createBillingExportRecord = jest
    .fn()
    .mockImplementation((_org: string, _actor: string, ids: string[]) =>
      Promise.resolve({
        exportId: 'export-1',
        exportedAt: new Date('2026-11-05T08:00:00.000Z'),
        rowCount: ids.length,
      }),
    );
  return service;
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject.');
}

type FlaggedBody = {
  code: string;
  message: string;
  flagged: Array<{
    visitId: string;
    dspName: string;
    clientName: string;
    reasons: Array<{ code: string }>;
  }>;
};

const flaggedBody = (error: unknown): FlaggedBody =>
  (error as UnprocessableEntityException).getResponse() as FlaggedBody;

describe('VisitService.exportBillingTimesheets', () => {
  it('exports a timesheet that passes the billing readiness check', async () => {
    const service = buildService([readyVisit()]);

    const result = await service.exportBillingTimesheets('org-1', 'admin-1', [
      VALID_ID,
    ]);

    expect(service.createBillingExportRecord).toHaveBeenCalledWith(
      'org-1',
      'admin-1',
      [VALID_ID],
      undefined,
    );
    const data = (
      result as {
        data: {
          rowCount: number;
          excludedCount: number;
          rows: Array<{ readyToBill: boolean; flags: unknown[] }>;
        };
      }
    ).data;
    expect(data.rowCount).toBe(1);
    expect(data.excludedCount).toBe(0);
    expect(data.rows[0].readyToBill).toBe(true);
    expect(data.rows[0].flags).toEqual([]);
  });

  it('returns 422 listing each flagged timesheet and its reasons', async () => {
    const service = buildService([flaggedVisit(), readyVisit()]);

    const error = await captureError(
      service.exportBillingTimesheets('org-1', 'admin-1', [VISIT_ID, VALID_ID]),
    );

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    const body = flaggedBody(error);
    expect(body.code).toBe('BILLING_NOT_READY');
    expect(body.flagged).toHaveLength(1);
    expect(body.flagged[0]).toMatchObject({
      visitId: VISIT_ID,
      dspName: 'Doris PersonaTest',
      clientName: 'Test Mary Smith',
    });
    expect(body.flagged[0].reasons.map((reason) => reason.code)).toEqual([
      'MISSING_GEO_IN',
      'MISSING_GEO_OUT',
      'NOTES_TOO_SHORT',
    ]);
    expect(body.message).toContain('Doris PersonaTest');
    expect(service.createBillingExportRecord).not.toHaveBeenCalled();
  });

  it('exports only the valid timesheets with excludeFlagged', async () => {
    const service = buildService([flaggedVisit(), readyVisit()]);

    const result = await service.exportBillingTimesheets(
      'org-1',
      'admin-1',
      [VISIT_ID, VALID_ID],
      undefined,
      { excludeFlagged: true },
    );

    expect(service.createBillingExportRecord).toHaveBeenCalledWith(
      'org-1',
      'admin-1',
      [VALID_ID],
      undefined,
    );
    const data = (
      result as {
        data: {
          rowCount: number;
          excludedCount: number;
          excluded: Array<{ visitId: string }>;
          rows: Array<{ visitId: string }>;
        };
      }
    ).data;
    expect(data.rowCount).toBe(1);
    expect(data.rows.map((row) => row.visitId)).toEqual([VALID_ID]);
    expect(data.excludedCount).toBe(1);
    expect(data.excluded[0].visitId).toBe(VISIT_ID);
  });

  it('errors with excludeFlagged when nothing is valid', async () => {
    const service = buildService([flaggedVisit()]);

    await expect(
      service.exportBillingTimesheets(
        'org-1',
        'admin-1',
        [VISIT_ID],
        undefined,
        { excludeFlagged: true },
      ),
    ).rejects.toThrow(/None of the selected timesheets are ready to bill/);
    expect(service.createBillingExportRecord).not.toHaveBeenCalled();
  });

  it('flags a timesheet with mileage waiting for review', async () => {
    const service = buildService([
      readyVisit({
        mileageAmount: 12,
        mileageReviewStatus: MileageReviewStatus.PENDING,
      }),
    ]);

    const error = await captureError(
      service.exportBillingTimesheets('org-1', 'admin-1', [VALID_ID]),
    );
    const body = flaggedBody(error);
    expect(body.flagged[0].reasons.map((reason) => reason.code)).toEqual([
      'MILEAGE_REVIEW_PENDING',
    ]);
    expect(service.createBillingExportRecord).not.toHaveBeenCalled();
  });

  it('flags a timesheet that is not approved', async () => {
    const service = buildService([
      readyVisit({ status: SHIFT_STATUS.COMPLETED }),
    ]);

    const error = await captureError(
      service.exportBillingTimesheets('org-1', 'admin-1', [VALID_ID]),
    );
    const body = flaggedBody(error);
    expect(body.flagged[0].reasons.map((reason) => reason.code)).toEqual([
      'NOT_APPROVED',
    ]);
  });
});

describe('VisitService.approveVisit billing readiness', () => {
  it('blocks approval and lists the missing geo and short notes', async () => {
    const service = buildService([]);
    service.visitRepository.findOne = jest
      .fn()
      .mockResolvedValue(flaggedVisit({ status: SHIFT_STATUS.COMPLETED }));

    const error = await captureError(
      service.approveVisit(VISIT_ID, 'org-1', undefined, 'admin-1'),
    );

    expect(error).toBeInstanceOf(BadRequestException);
    const body = (error as BadRequestException).getResponse() as {
      message: string;
      readinessIssues: Array<{ code: string }>;
    };
    expect(body.readinessIssues.map((issue) => issue.code)).toEqual([
      'MISSING_GEO_IN',
      'MISSING_GEO_OUT',
      'NOTES_TOO_SHORT',
    ]);
    expect(body.message).toContain('Geo in location is required.');
    expect(body.message).toContain('at least 60 characters');
  });
});

describe('VisitService.getBillingReport flags', () => {
  it('marks rows with readiness issues as not ready with their reasons', async () => {
    const visits = [flaggedVisit(), readyVisit()];
    const queryBuilder: Record<string, jest.Mock> = {};
    for (const method of [
      'leftJoin',
      'where',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'skip',
      'take',
    ]) {
      queryBuilder[method] = jest.fn(() => queryBuilder);
    }
    queryBuilder.getManyAndCount = jest
      .fn()
      .mockResolvedValue([visits, visits.length]);

    const service = buildService(visits);
    (
      service.visitRepository as unknown as { createQueryBuilder: jest.Mock }
    ).createQueryBuilder = jest.fn(() => queryBuilder);

    const result = (await service.getBillingReport('org-1', {
      page: 1,
      limit: 10,
    })) as {
      data: {
        rows: Array<{
          visitId: string;
          readyToBill: boolean;
          billingStatus: string;
          flags: Array<{ code: string }>;
        }>;
      };
    };

    const [flagged, ready] = result.data.rows;
    expect(flagged.visitId).toBe(VISIT_ID);
    expect(flagged.readyToBill).toBe(false);
    expect(flagged.billingStatus).toBe('Not ready');
    expect(flagged.flags.map((flag) => flag.code)).toEqual([
      'MISSING_GEO_IN',
      'MISSING_GEO_OUT',
      'NOTES_TOO_SHORT',
    ]);
    expect(ready.readyToBill).toBe(true);
    expect(ready.billingStatus).toBe('Ready to bill');
    expect(ready.flags).toEqual([]);
  });
});
