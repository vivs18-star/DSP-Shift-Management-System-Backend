import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import {
  SHIFT_INCIDENT_CLIENT_REQUEST_UNIQUE_INDEX,
  ShiftIncidentService,
} from './shift-incident.service';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DSP_ID = '22222222-2222-4222-8222-222222222222';
const VISIT_ID = '33333333-3333-4333-8333-333333333333';
const REQ_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const dsp = {
  id: DSP_ID,
  org_id: ORG_ID,
  role: Roles.DSP,
} as AuthTokenPayload;

type Row = Record<string, unknown> & { id: string };

function build() {
  const rows: Row[] = [];
  const incidentRepo = {
    findOne: jest.fn(
      ({
        where,
      }: {
        where: { createdBy: string; clientRequestId: string };
      }) =>
        Promise.resolve(
          rows.find(
            (row) =>
              row.createdBy === where.createdBy &&
              row.clientRequestId === where.clientRequestId,
          ) ?? null,
        ),
    ),
    create: jest.fn((data: Record<string, unknown>) => data),
    save: jest.fn((data: Record<string, unknown>) => {
      const row = { id: `incident-${rows.length + 1}`, ...data };
      rows.push(row);
      return Promise.resolve(row);
    }),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const visitRepo = {
    findOne: jest.fn().mockResolvedValue({
      id: VISIT_ID,
      orgId: ORG_ID,
      dspId: DSP_ID,
      clientId: null,
      address: '1 Main St',
    }),
  };
  const patientRepo = { findOne: jest.fn().mockResolvedValue(null) };
  const userRepo = { findOne: jest.fn().mockResolvedValue(null) };
  const actionItemService = {
    createManualIncidentAlert: jest.fn().mockResolvedValue({ id: 'alert-1' }),
  };
  const incidentKeywordScanService = {
    scanAndAlert: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ShiftIncidentService(
    incidentRepo as never,
    visitRepo as never,
    patientRepo as never,
    userRepo as never,
    actionItemService as never,
    incidentKeywordScanService as never,
  );
  return { service, rows, incidentRepo, actionItemService };
}

describe('ShiftIncidentService offline capture', () => {
  it('stores the client request id and uses the captured time as the incident time', async () => {
    const { service, rows } = build();

    const { incident, deduplicated } = await service.createWithReceipt(
      {
        visitId: VISIT_ID,
        details: 'Client fell',
        clientRequestId: REQ_A,
        clientCapturedAt: '2026-01-01T10:00:00.000Z',
      },
      dsp,
    );

    expect(deduplicated).toBe(false);
    expect(rows).toHaveLength(1);
    expect(incident).toMatchObject({
      clientRequestId: REQ_A,
      createdBy: DSP_ID,
    });
    expect((incident.occurredAt as Date).toISOString()).toBe(
      '2026-01-01T10:00:00.000Z',
    );
    expect((incident.clientCapturedAt as Date).toISOString()).toBe(
      '2026-01-01T10:00:00.000Z',
    );
  });

  it('returns the original report and raises no second alert on replay', async () => {
    const { service, rows, actionItemService } = build();
    const dto = {
      visitId: VISIT_ID,
      details: 'Client fell',
      clientRequestId: REQ_A,
    };

    const first = await service.createWithReceipt(dto, dsp);
    const replay = await service.createWithReceipt(dto, dsp);

    expect(replay.deduplicated).toBe(true);
    expect(replay.incident.id).toBe(first.incident.id);
    expect(rows).toHaveLength(1);
    expect(actionItemService.createManualIncidentAlert).toHaveBeenCalledTimes(
      1,
    );
  });

  it('rejects a reused client request id on a different shift', async () => {
    const { service, rows } = build();
    rows.push({
      id: 'incident-x',
      visitId: 'another-visit',
      createdBy: DSP_ID,
      clientRequestId: REQ_A,
    });

    await expect(
      service.createWithReceipt(
        { visitId: VISIT_ID, details: 'x', clientRequestId: REQ_A },
        dsp,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('answers as a duplicate when a concurrent upload won the unique index', async () => {
    const { service, incidentRepo, actionItemService } = build();
    const winner = {
      id: 'incident-winner',
      visitId: VISIT_ID,
      createdBy: DSP_ID,
      clientRequestId: REQ_A,
    };
    incidentRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winner);
    incidentRepo.save.mockRejectedValueOnce(
      new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('duplicate key'), {
          code: '23505',
          constraint: SHIFT_INCIDENT_CLIENT_REQUEST_UNIQUE_INDEX,
        }),
      ),
    );

    const result = await service.createWithReceipt(
      { visitId: VISIT_ID, details: 'x', clientRequestId: REQ_A },
      dsp,
    );

    expect(result).toMatchObject({
      deduplicated: true,
      incident: { id: 'incident-winner' },
    });
    expect(actionItemService.createManualIncidentAlert).not.toHaveBeenCalled();
  });

  it('keeps creating a new report every time when no client request id is sent', async () => {
    const { service, rows } = build();

    await service.create({ visitId: VISIT_ID, details: 'one' }, dsp);
    await service.create({ visitId: VISIT_ID, details: 'two' }, dsp);

    expect(rows).toHaveLength(2);
  });
});
