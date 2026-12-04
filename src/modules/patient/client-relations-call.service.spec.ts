/* eslint-disable @typescript-eslint/no-unsafe-return */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ACTIVITY_LOGS } from '@common/constants';
import { ClientRelationsCallService } from './client-relations-call.service';
import { ClientRelationsCall } from './entities/client-relations-call.entity';
import { Patient } from './entities/patient.entity';

describe('ClientRelationsCallService', () => {
  const patientRepository = {
    findOne: jest.fn(),
  };
  const callRepository = {
    create: jest.fn((value) => value),
    save: jest.fn(),
    query: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const activityLogger = {
    success: jest.fn(),
  };

  const manager = {
    getRepository: jest.fn(),
  };
  const dataSource = {
    // eslint-disable-next-line @typescript-eslint/require-await
    transaction: jest.fn(async (cb) => cb(manager)),
  };

  const service = new ClientRelationsCallService(
    patientRepository as never,
    callRepository as never,
    dataSource as never,
    activityLogger as never,
  );

  const orgId = 'org-1';
  const patientId = 'patient-1';
  const userId = 'admin-1';

  beforeEach(() => {
    jest.clearAllMocks();
    patientRepository.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      firstName: 'Jane',
      lastName: 'Doe',
      lastCallAt: null,
    });
  });

  it('creates a call and updates lastCallAt from MAX(call_date_time)', async () => {
    const callDateTime = new Date('2020-01-15T10:00:00.000Z');
    const callRepo = {
      create: jest.fn((value) => value),
      save: jest.fn().mockResolvedValue({
        id: 'call-1',
        patientId,
        callDateTime,
      }),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({
          maxCallDateTime: callDateTime,
        }),
      })),
    };
    const patientRepo = {
      update: jest.fn().mockResolvedValue(undefined),
    };
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === ClientRelationsCall) return callRepo;
      if (entity === Patient) return patientRepo;
      throw new Error('Unexpected repository');
    });

    const result = await service.createCall(
      patientId,
      orgId,
      {
        callDateTime: callDateTime.toISOString(),
        notes: 'Follow-up call',
        concerns: 'Scheduling issue',
      },
      userId,
    );

    expect(result.data?.id).toBe('call-1');
    expect(patientRepo.update).toHaveBeenCalledWith(
      { id: patientId, orgId },
      { lastCallAt: callDateTime },
    );
    expect(activityLogger.success).toHaveBeenCalledWith(
      ACTIVITY_LOGS.RECORD_CLIENT_RELATIONS_CALL,
      expect.objectContaining({
        actorUserId: userId,
        orgId,
      }),
    );
  });

  it('does not overwrite newer lastCallAt when saving an older backdated call', async () => {
    const newerCallAt = new Date('2020-01-15T12:00:00.000Z');
    const backdatedCallAt = new Date('2020-01-10T10:00:00.000Z');
    const callRepo = {
      create: jest.fn((value) => value),
      save: jest.fn().mockResolvedValue({
        id: 'call-2',
        patientId,
        callDateTime: backdatedCallAt,
      }),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({
          maxCallDateTime: newerCallAt,
        }),
      })),
    };
    const patientRepo = {
      update: jest.fn().mockResolvedValue(undefined),
    };
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === ClientRelationsCall) return callRepo;
      if (entity === Patient) return patientRepo;
      throw new Error('Unexpected repository');
    });

    await service.createCall(
      patientId,
      orgId,
      { callDateTime: backdatedCallAt.toISOString() },
      userId,
    );

    expect(patientRepo.update).toHaveBeenCalledWith(
      { id: patientId, orgId },
      { lastCallAt: newerCallAt },
    );
  });

  it('rejects future call date/time', async () => {
    await expect(
      service.createCall(
        patientId,
        orgId,
        { callDateTime: new Date(Date.now() + 60_000).toISOString() },
        userId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown patient', async () => {
    patientRepository.findOne.mockResolvedValue(null);

    await expect(
      service.createCall(
        patientId,
        orgId,
        { callDateTime: new Date().toISOString() },
        userId,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns paginated history rows', async () => {
    callRepository.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([
        {
          id: 'call-1',
          callDateTime: '2026-08-21T15:00:00.000Z',
          notes: 'Notes',
          concerns: 'Concerns',
          recordedByUserId: userId,
          recordedByName: 'Admin User',
          recordedByEmail: 'admin@example.com',
          createdAt: '2026-08-21T15:01:00.000Z',
        },
      ]);

    const result = await service.getHistory(patientId, orgId, 1, 20);

    expect(result.data?.rows).toHaveLength(1);
    expect(result.data?.total).toBe(1);
  });
});
