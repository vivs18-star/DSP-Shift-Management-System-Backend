import { ForbiddenException } from '@nestjs/common';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { ShiftCarePlanItemStatus } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { ShiftEvidenceType } from '@modules/shift-evidence/entities/shift-evidence.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftHandoffService } from './shift-handoff.service';

describe('ShiftHandoffService', () => {
  let service: ShiftHandoffService;
  let visitRepo: {
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let patientRepo: { findOne: jest.Mock };
  let itemRepo: { find: jest.Mock };
  let evidenceRepo: { find: jest.Mock };
  let trackingLogRepo: { find: jest.Mock };
  let userRepo: { findOne: jest.Mock };

  const dspUser: AuthTokenPayload = {
    id: 'dsp-2',
    org_id: 'org-1',
    role: Roles.DSP,
  };

  beforeEach(() => {
    visitRepo = {
      findOne: jest.fn(),
      update: jest.fn(),
    };
    patientRepo = { findOne: jest.fn() };
    itemRepo = { find: jest.fn().mockResolvedValue([]) };
    evidenceRepo = { find: jest.fn().mockResolvedValue([]) };
    trackingLogRepo = { find: jest.fn().mockResolvedValue([]) };
    userRepo = { findOne: jest.fn() };

    service = new ShiftHandoffService(
      visitRepo as never,
      patientRepo as never,
      itemRepo as never,
      evidenceRepo as never,
      trackingLogRepo as never,
      userRepo as never,
    );
  });

  it('returns null source when linked shift is still running', async () => {
    const target = {
      id: 'visit-2',
      clientId: 'client-1',
      handoffSourceVisitId: 'visit-1',
      patient: { allowTwoToOneCare: true },
    } as Visit;

    visitRepo.findOne.mockResolvedValue({
      id: 'visit-1',
      clientId: 'client-1',
      status: SHIFT_STATUS.RUNNING,
      endedAt: null,
    });

    const source = await service.resolveSourceVisit(target);
    expect(source).toBeNull();
  });

  it('returns linked visit when source shift is completed', async () => {
    const target = {
      id: 'visit-2',
      clientId: 'client-1',
      handoffSourceVisitId: 'visit-1',
      patient: { allowTwoToOneCare: true },
    } as Visit;

    const completedSource = {
      id: 'visit-1',
      clientId: 'client-1',
      status: SHIFT_STATUS.COMPLETED,
      endedAt: new Date('2026-06-16T16:00:00Z'),
      dsp: { id: 'dsp-1', firstName: 'Alex', lastName: 'River' },
    } as Visit;

    visitRepo.findOne.mockResolvedValue(completedSource);

    const source = await service.resolveSourceVisit(target);
    expect(source?.id).toBe('visit-1');
  });

  it('returns null source when allowTwoToOneCare is false', async () => {
    const target = {
      id: 'visit-2',
      clientId: 'client-1',
      handoffSourceVisitId: null,
      patient: { allowTwoToOneCare: false },
    } as Visit;

    const source = await service.resolveSourceVisit(target);
    expect(source).toBeNull();
  });

  it('returns null when handoffSourceVisitId is not set', async () => {
    const target = {
      id: 'visit-2',
      clientId: 'client-1',
      handoffSourceVisitId: null,
      patient: { allowTwoToOneCare: true },
    } as Visit;

    const source = await service.resolveSourceVisit(target);
    expect(source).toBeNull();
    expect(visitRepo.findOne).not.toHaveBeenCalled();
  });

  it('assembles care plan counts from source visit items', async () => {
    const sourceVisit = {
      id: 'visit-1',
      dspId: 'dsp-1',
      clientId: 'client-1',
      status: SHIFT_STATUS.COMPLETED,
      startedAt: new Date('2026-06-12T08:00:00Z'),
      endedAt: new Date('2026-06-12T16:00:00Z'),
      dsp: { id: 'dsp-1', firstName: 'Alex', lastName: 'River' },
      patient: { firstName: 'Jamie', lastName: 'Lee' },
    } as Visit;
    const targetVisit = {
      id: 'visit-2',
      clientId: 'client-1',
      handoffAcknowledgedAt: null,
    } as Visit;

    itemRepo.find.mockResolvedValue([
      {
        id: 'item-1',
        label: 'Medication',
        status: ShiftCarePlanItemStatus.COMPLETED,
        comment: null,
      },
      {
        id: 'item-2',
        label: 'Meal prep',
        status: ShiftCarePlanItemStatus.PENDING,
        comment: null,
      },
      {
        id: 'item-3',
        label: 'Walk',
        status: ShiftCarePlanItemStatus.SKIPPED,
        comment: 'Client declined',
      },
    ]);
    evidenceRepo.find.mockResolvedValue([
      {
        id: 'ev-1',
        type: ShiftEvidenceType.NOTEPAD,
        content: 'Client was calm this morning.',
        transcriptText: null,
        createdAt: new Date('2026-06-12T09:00:00Z'),
      },
    ]);
    trackingLogRepo.find.mockResolvedValue([
      {
        status: 'BREAK_START',
        timestamp: new Date('2026-06-12T10:00:00Z'),
      },
    ]);

    const recap = await service.buildRecap(sourceVisit, targetVisit);

    expect(recap.carePlanSummary).toEqual(
      expect.objectContaining({
        total: 3,
        completed: 1,
        skipped: 1,
        pending: 1,
      }),
    );
    expect(recap.notes).toHaveLength(1);
    expect(recap.breakLog).toEqual([
      {
        event: 'BREAK_START',
        timestamp: '2026-06-12T10:00:00.000Z',
      },
    ]);
    expect(recap.sourceDsp.firstName).toBe('Alex');
  });

  it('sets acknowledgedAt on acknowledgeHandoff', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'visit-2',
      orgId: 'org-1',
      dspId: 'dsp-2',
      handoffSourceVisitId: 'visit-1',
      handoffAcknowledgedAt: null,
    });
    visitRepo.update.mockResolvedValue(undefined);

    const result = await service.acknowledgeHandoff('visit-2', dspUser);

    expect(visitRepo.update).toHaveBeenCalledWith(
      'visit-2',
      expect.objectContaining({
        handoffAcknowledgedAt: expect.any(Date),
      }),
    );
    expect(result.acknowledgedAt).toBeTruthy();
  });

  it('throws when DSP does not own visit on acknowledge', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'visit-2',
      orgId: 'org-1',
      dspId: 'other-dsp',
      handoffSourceVisitId: 'visit-1',
      handoffAcknowledgedAt: null,
    });

    await expect(
      service.acknowledgeHandoff('visit-2', dspUser),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns recap when handoff was already acknowledged', async () => {
    visitRepo.findOne
      .mockResolvedValueOnce({
        id: 'visit-2',
        orgId: 'org-1',
        dspId: 'dsp-2',
        clientId: 'client-1',
        handoffSourceVisitId: 'visit-1',
        handoffAcknowledgedAt: new Date('2026-06-18T20:00:00Z'),
        patient: { allowTwoToOneCare: true },
      })
      .mockResolvedValueOnce({
        id: 'visit-1',
        clientId: 'client-1',
        status: SHIFT_STATUS.COMPLETED,
        endedAt: new Date('2026-06-18T19:15:00Z'),
        dsp: { id: 'dsp-1', firstName: 'DSP', lastName: 'User' },
        patient: { firstName: 'Test', lastName: 'Client' },
      });

    itemRepo.find.mockResolvedValue([]);
    evidenceRepo.find.mockResolvedValue([]);
    trackingLogRepo.find.mockResolvedValue([]);

    const recap = await service.getHandoff('visit-2', dspUser);

    expect(recap.sourceVisitId).toBe('visit-1');
    expect(recap.acknowledgedAt).toBeTruthy();
  });
});
