/* eslint-disable @typescript-eslint/no-unsafe-return */
import { BadRequestException } from '@nestjs/common';
import { PatientMilesService } from './patient-miles.service';
import { PatientMilesMonthlyBucket } from './entities/patient-miles-monthly-bucket.entity';
import { PatientMilesAdjustment } from './entities/patient-miles-adjustment.entity';

describe('PatientMilesService', () => {
  const patientRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
  };
  const adjustmentRepository = {
    create: jest.fn((value) => value),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
    query: jest.fn(),
  };
  const bucketRepository = {
    findOne: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const manager = {
    findOne: jest.fn(),
    getRepository: jest.fn(),
    create: jest.fn((entity, value) => value),
    save: jest.fn(),
    query: jest.fn(),
  };
  const dataSource = {
    // eslint-disable-next-line @typescript-eslint/require-await
    transaction: jest.fn(async (cb) => cb(manager)),
  };

  const service = new PatientMilesService(
    patientRepository as never,
    adjustmentRepository as never,
    bucketRepository as never,
    dataSource as never,
  );

  const patientId = 'patient-1';
  const visitId = 'visit-1';
  const orgId = 'org-1';

  beforeEach(() => {
    jest.clearAllMocks();
    patientRepository.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      availableMiles: 20,
      monthlyMilesAllocation: 50,
    });
  });

  it('blocks mileage deduction when it exceeds remaining balance', async () => {
    const bucketRepo = {
      findOne: jest.fn().mockResolvedValue({
        patientId,
        monthKey: '2026-08',
        currentBalance: 5,
      }),
      create: jest.fn(),
      save: jest.fn(),
    };
    manager.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      availableMiles: 5,
      monthlyMilesAllocation: 50,
    });
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === PatientMilesMonthlyBucket) return bucketRepo;
      if (entity === PatientMilesAdjustment) {
        return { create: jest.fn(), save: jest.fn() };
      }
      throw new Error('Unexpected repository');
    });

    await expect(
      service.applyMileageDeduction(
        patientId,
        10,
        visitId,
        'user-1',
        '2026-08',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deducts mileage and marks visit as subtracted', async () => {
    const bucket = {
      patientId,
      monthKey: '2026-08',
      currentBalance: 20,
    } as PatientMilesMonthlyBucket;
    const bucketRepo = {
      findOne: jest.fn().mockResolvedValue(bucket),
      create: jest.fn(),
      save: jest.fn().mockImplementation((next) => next),
    };
    const adjustmentRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(),
    };
    manager.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      availableMiles: 20,
      monthlyMilesAllocation: 50,
    });
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === PatientMilesMonthlyBucket) return bucketRepo;
      if (entity === PatientMilesAdjustment) return adjustmentRepo;
      throw new Error('Unexpected repository');
    });

    await service.applyMileageDeduction(
      patientId,
      8,
      visitId,
      'user-1',
      '2026-08',
    );

    expect(bucket.currentBalance).toBe(12);
    expect(manager.query).toHaveBeenCalledWith(
      `UPDATE visits SET mileage_subtracted = true WHERE id = $1`,
      [visitId],
    );
  });

  it('refunds mileage deduction', async () => {
    const bucket = {
      patientId,
      monthKey: '2026-08',
      currentBalance: 12,
    } as PatientMilesMonthlyBucket;
    const bucketRepo = {
      findOne: jest.fn().mockResolvedValue(bucket),
      create: jest.fn(),
      save: jest.fn().mockImplementation((next) => next),
    };
    manager.findOne.mockResolvedValue({
      id: patientId,
      orgId,
      availableMiles: 12,
      monthlyMilesAllocation: 50,
    });
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === PatientMilesMonthlyBucket) return bucketRepo;
      if (entity === PatientMilesAdjustment) {
        return { create: jest.fn((value) => value), save: jest.fn() };
      }
      throw new Error('Unexpected repository');
    });

    await service.refundMileageDeduction(
      patientId,
      8,
      visitId,
      'user-1',
      '2026-08',
    );

    expect(bucket.currentBalance).toBe(20);
  });
});
