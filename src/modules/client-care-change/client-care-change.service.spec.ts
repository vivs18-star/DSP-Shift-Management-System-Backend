import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { ClientCareChangeService } from './client-care-change.service';
import {
  ClientCareChangeAcknowledgement,
  ClientCareChangeAckStatus,
} from './entities/client-care-change-acknowledgement.entity';
import { ClientCareChangeEvent } from './entities/client-care-change-event.entity';
import {
  CARE_CHANGE_ACK_REQUIRED_CODE,
} from './client-care-change.service';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

describe('ClientCareChangeService', () => {
  let service: ClientCareChangeService;
  let eventRepository: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
  };
  let ackRepository: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let caregiverPatientRepository: { find: jest.Mock };
  let patientRepository: { findOne: jest.Mock };
  let visitRepository: { findOne: jest.Mock; createQueryBuilder: jest.Mock };
  let notificationService: {
    saveAndEmitRequiredBulkNotifications: jest.Mock;
  };
  let dataSource: { transaction: jest.Mock; manager: unknown };

  const dspUser: AuthTokenPayload = {
    id: 'dsp-1',
    org_id: 'org-1',
    role: Roles.DSP,
  };

  beforeEach(() => {
    eventRepository = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((payload) => payload),
      save: jest.fn(async (payload) => ({
        ...payload,
        id: 'event-1',
        createdAt: new Date(),
      })),
      update: jest.fn(),
    };
    ackRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((payload) => payload),
      save: jest.fn(async (payload) => ({ ...payload, id: 'ack-1' })),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    caregiverPatientRepository = {
      find: jest.fn().mockResolvedValue([{ userId: 'dsp-1' }]),
    };
    patientRepository = {
      findOne: jest.fn().mockResolvedValue({
        firstName: 'Jamie',
        lastName: 'Client',
      }),
    };
    visitRepository = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      })),
    };
    notificationService = {
      saveAndEmitRequiredBulkNotifications: jest
        .fn()
        .mockResolvedValue(undefined),
    };

    const manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === ClientCareChangeEvent) return eventRepository;
        if (entity === ClientCareChangeAcknowledgement) return ackRepository;
        if (entity === CaregiverPatient) return caregiverPatientRepository;
        if (entity === Visit) return visitRepository;
        return {};
      }),
    };

    dataSource = {
      manager: manager as DataSource['manager'],
      transaction: jest.fn(async (cb: (m: typeof manager) => Promise<unknown>) =>
        cb(manager),
      ),
    };

    service = new ClientCareChangeService(
      eventRepository as never,
      ackRepository as never,
      caregiverPatientRepository as never,
      patientRepository as never,
      visitRepository as never,
      dataSource as never,
      notificationService as never,
    );
  });

  it('creates an event and pending acknowledgement for assigned DSPs', async () => {
    eventRepository.find.mockResolvedValue([]);
    ackRepository.findOne.mockResolvedValue(null);

    const result = await service.processPatientFieldUpdate({
      orgId: 'org-1',
      clientId: 'client-1',
      actorUserId: 'admin-1',
      changedFields: {
        notes: { oldValue: 'a', newValue: 'b' },
      },
    });

    expect(result?.id).toBe('event-1');
    expect(ackRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        dspId: 'dsp-1',
        status: ClientCareChangeAckStatus.PENDING,
      }),
    );
    expect(
      notificationService.saveAndEmitRequiredBulkNotifications,
    ).toHaveBeenCalled();
  });

  it('supersedes prior open events and reuses pending acknowledgement row', async () => {
    eventRepository.find.mockResolvedValue([{ id: 'event-old' }]);
    ackRepository.findOne.mockResolvedValue({
      id: 'ack-existing',
      eventId: 'event-old',
      status: ClientCareChangeAckStatus.PENDING,
    });

    await service.processPatientFieldUpdate({
      orgId: 'org-1',
      clientId: 'client-1',
      changedFields: {
        medicationSupportRequired: { oldValue: false, newValue: true },
      },
    });

    expect(eventRepository.update).toHaveBeenCalled();
    expect(ackRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ack-existing',
        eventId: 'event-1',
      }),
    );
  });

  it('blocks clock-in when a pending acknowledgement exists', async () => {
    ackRepository.findOne.mockResolvedValue({
      id: 'ack-1',
      event: { id: 'event-1', supersededAt: null },
    });

    await expect(
      service.assertClockInAllowed({
        orgId: 'org-1',
        clientId: 'client-1',
        dspId: 'dsp-1',
      }),
    ).rejects.toThrow(BadRequestException);

    let caught: BadRequestException | null = null;
    try {
      await service.assertClockInAllowed({
        orgId: 'org-1',
        clientId: 'client-1',
        dspId: 'dsp-1',
      });
    } catch (error) {
      caught = error as BadRequestException;
    }
    const body = caught?.getResponse() as Record<string, unknown>;
    expect(body?.code).toBe(CARE_CHANGE_ACK_REQUIRED_CODE);
    expect(body?.eventId).toBe('event-1');
  });

  it('allows clock-in when no pending acknowledgement exists', async () => {
    ackRepository.findOne.mockResolvedValue(null);
    await expect(
      service.assertClockInAllowed({
        orgId: 'org-1',
        clientId: 'client-1',
        dspId: 'dsp-1',
      }),
    ).resolves.toBeUndefined();
  });

  it('records acknowledgement with user and timestamp', async () => {
    ackRepository.findOne.mockResolvedValue({
      id: 'ack-1',
      eventId: 'event-1',
      orgId: 'org-1',
      dspId: 'dsp-1',
      status: ClientCareChangeAckStatus.PENDING,
      event: { supersededAt: null },
    });

    const response = await service.acknowledge('event-1', dspUser);
    expect(response.data.acknowledgedAt).toBeDefined();
    expect(ackRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: ClientCareChangeAckStatus.ACKNOWLEDGED,
        acknowledgedByUserId: 'dsp-1',
      }),
    );
  });

  it('cancels pending acknowledgements for unassigned DSPs', async () => {
    ackRepository.find.mockResolvedValue([
      { id: 'ack-1', dspId: 'dsp-removed' },
    ]);
    caregiverPatientRepository.find.mockResolvedValue([]);

    await service.cancelPendingForUnassignedDsps('org-1', 'client-1');

    expect(ackRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: expect.anything() }),
      { status: ClientCareChangeAckStatus.CANCELLED },
    );
  });

  it('skips event creation when changes are not important', async () => {
    const result = await service.processPatientFieldUpdate({
      orgId: 'org-1',
      clientId: 'client-1',
      changedFields: {
        firstName: { oldValue: 'A', newValue: 'B' },
      },
    });
    expect(result).toBeNull();
    expect(eventRepository.save).not.toHaveBeenCalled();
  });
});
