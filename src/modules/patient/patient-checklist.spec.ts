import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Patient } from './entities/patient.entity';
import { PatientService } from './patient.service';

describe('PatientService checklist tab', () => {
  const orgId = 'org-1';
  const patientId = '33333333-3333-4333-8333-333333333333';
  const user = { id: 'actor-1', org_id: orgId, role: 'admin' };

  const baseItems = [
    {
      id: 'item-1',
      label: 'Cue medication',
      actionable: true,
      frequencyKind: 'DAILY',
      commentRequired: true,
      noteRequired: true,
      timeRequired: false,
      commentHelpText: 'Notes',
      category: 'SUPPORT_NEEDS',
      categoryColor: '#abc',
    },
    {
      id: 'item-2',
      label: 'Submit MAR',
      actionable: true,
      frequencyKind: 'ONCE_PER_SHIFT',
      category: 'CHECKLIST',
    },
  ];

  function buildService(initialLabels: unknown[] | null = baseItems) {
    const state: { patient: Record<string, unknown> } = {
      patient: {
        id: patientId,
        orgId,
        notes: 'old',
        carePlanLabels: initialLabels,
        carePlanCustomOptions: ['custom'],
      },
    };
    const patientRepository = {
      findOne: jest.fn(({ where }: { where: { id: string; orgId?: string } }) =>
        Promise.resolve(
          where.id === patientId &&
            (where.orgId === undefined || where.orgId === orgId)
            ? { ...state.patient }
            : null,
        ),
      ),
      update: jest.fn((_id: string, payload: Record<string, unknown>) => {
        state.patient = { ...state.patient, ...payload };
        return Promise.resolve({ affected: 1 });
      }),
    };
    const service = Object.create(PatientService.prototype) as any;
    service.patientRepository = patientRepository;
    service.caregiverPatientRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
    };
    service.careCoordinatorPatientRepository = {
      find: jest.fn().mockResolvedValue([]),
    };
    service.systemConfigRepository = { find: jest.fn().mockResolvedValue([]) };
    const fileTypeQuery = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    service.clientFileTypeRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(fileTypeQuery),
    };
    service.eventEmitter = { emit: jest.fn() };
    service.clientCareChangeService = {
      hasImportantClientChanges: jest.fn().mockReturnValue(false),
      cancelPendingForUnassignedDsps: jest.fn().mockResolvedValue(undefined),
      processPatientFieldUpdate: jest.fn().mockResolvedValue(undefined),
    };
    service.logger = { warn: jest.fn(), error: jest.fn() };
    const historyRepo = {
      create: jest.fn((row: Record<string, unknown>) => row),
      save: jest.fn((row: Record<string, unknown>) =>
        Promise.resolve({ id: 'log-1', ...row }),
      ),
    };
    service.dataSource = {
      transaction: jest.fn(
        (work: (manager: { getRepository: (e: unknown) => unknown }) => unknown) =>
          work({
            getRepository: (entity: unknown) =>
              entity === Patient ? patientRepository : historyRepo,
          }),
      ),
    };
    return { service, patientRepository, state, historyRepo };
  }

  it('lists checklist items with frequency, category, flags and help texts', async () => {
    const { service } = buildService();
    const result = await service.getChecklistItems(patientId, user);
    expect(result.data.carePlanCustomOptions).toEqual(['custom']);
    expect(result.data.carePlanLabels).toHaveLength(2);
    expect(result.data.carePlanLabels[0]).toMatchObject({
      id: 'item-1',
      label: 'Cue medication',
      frequencyKind: 'DAILY',
      category: 'SUPPORT_NEEDS',
      categoryColor: '#abc',
      commentRequired: true,
      timeRequired: false,
      commentHelpText: 'Notes',
    });
  });

  it('rejects a client from another organization', async () => {
    const { service } = buildService();
    await expect(
      service.getChecklistItems(patientId, { ...user, org_id: 'org-2' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('answers 404 for a non-UUID client id without querying the database (issue #1292)', async () => {
    const { service, patientRepository } = buildService();
    // Postgres rejects a non-UUID id cast, which surfaced as 400 "Database error".
    patientRepository.findOne.mockImplementation(() =>
      Promise.reject(new Error('invalid input syntax for type uuid')),
    );
    for (const badId of ['{patientId}', 'undefined', 'patient-1']) {
      await expect(
        service.getChecklistItems(badId, user),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.replaceChecklistItems(
          badId,
          { carePlanLabels: [], changeReason: 'x' },
          user,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.addChecklistItem(badId, { label: 'New' }, user),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.updateChecklistItem(badId, 'item-1', { label: 'x' }, user),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.removeChecklistItem(badId, 'item-1', user),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.update(badId, { notes: 'x' }, user.id, orgId),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(patientRepository.findOne).not.toHaveBeenCalled();
  });

  it('updates a single item and keeps the others', async () => {
    const { service, state } = buildService();
    const result = await service.updateChecklistItem(
      patientId,
      'item-2',
      {
        frequencyKind: 'WEEKLY',
        timeRequired: true,
        timeHelpText: 'Time',
        changeReason: 'New schedule',
      },
      user,
    );
    expect(result.data.item).toMatchObject({
      id: 'item-2',
      label: 'Submit MAR',
      frequencyKind: 'WEEKLY',
      timeRequired: true,
      timeHelpText: 'Time',
    });
    expect(result.data.item).not.toHaveProperty('changeReason');
    const saved = state.patient.carePlanLabels as Array<{ id: string }>;
    expect(saved.map((item) => item.id)).toEqual(['item-1', 'item-2']);
    expect(state.patient.notes).toBe('old');
  });

  it('asks for a reason when a checklist tab change has none', async () => {
    const { service, state } = buildService();
    await expect(
      service.updateChecklistItem(
        patientId,
        'item-2',
        { frequencyKind: 'WEEKLY' },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(state.patient.carePlanLabels).toEqual(baseItems);
  });

  it('adds and removes single items', async () => {
    const { service, state } = buildService();
    const added = await service.addChecklistItem(
      patientId,
      { label: 'New support', changeReason: 'New support need' },
      user,
    );
    const newId = added.data.item.id as string;
    expect(newId).toBeTruthy();
    expect(added.data.item).not.toHaveProperty('changeReason');
    expect(
      (state.patient.carePlanLabels as unknown[]).map(
        (item) => (item as { id: string }).id,
      ),
    ).toEqual(['item-1', 'item-2', newId]);

    await service.removeChecklistItem(
      patientId,
      'item-1',
      user,
      'No longer needed',
    );
    expect(
      (state.patient.carePlanLabels as unknown[]).map(
        (item) => (item as { id: string }).id,
      ),
    ).toEqual(['item-2', newId]);

    await expect(
      service.removeChecklistItem(patientId, 'missing', user),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('replaces the whole checklist from the tab save', async () => {
    const { service, state } = buildService();
    await service.replaceChecklistItems(
      patientId,
      {
        carePlanLabels: [{ id: 'item-1', label: 'Only one' }],
        changeReason: 'Care plan review',
      },
      user,
    );
    expect(state.patient.carePlanLabels).toEqual([
      expect.objectContaining({ id: 'item-1', label: 'Only one' }),
    ]);
    expect(state.patient.carePlanCustomOptions).toEqual(['custom']);
  });

  it('does not clear checklist items when the Information tab omits them', async () => {
    const { service, patientRepository, state } = buildService();
    await service.update(patientId, { notes: 'new notes' }, user.id);
    const payload = patientRepository.update.mock.calls[0][1];
    expect(payload).not.toHaveProperty('carePlanLabels');
    expect(state.patient.notes).toBe('new notes');
    expect(state.patient.carePlanLabels).toEqual(baseItems);
  });

  it('persists ids for legacy string checklist items so they can be edited', async () => {
    const { service, state } = buildService(['Legacy item']);
    const first = await service.getChecklistItems(patientId, user);
    const id = first.data.carePlanLabels[0].id as string;
    expect(id).toBeTruthy();
    const second = await service.getChecklistItems(patientId, user);
    expect(second.data.carePlanLabels[0].id).toBe(id);
    expect((state.patient.carePlanLabels as Array<{ id: string }>)[0].id).toBe(
      id,
    );
  });
});
