import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { AuditLogsService } from './audit-logs.service';
import { AuditLog } from './entities/audit-log.entity';

describe('AuditLogsService', () => {
  let service: AuditLogsService;
  const rowsQb = {
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([{ id: 'log-1' }]),
  };
  const countQb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    getCount: jest.fn().mockResolvedValue(65000),
  };

  beforeEach(async () => {
    rowsQb.select.mockClear();
    countQb.leftJoin.mockClear();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditLogsService,
        {
          provide: getRepositoryToken(AuditLog),
          useValue: {
            createQueryBuilder: jest
              .fn()
              .mockReturnValueOnce(rowsQb)
              .mockReturnValueOnce(countQb),
          },
        },
        { provide: AppLogger, useValue: { error: jest.fn() } },
      ],
    }).compile();

    service = module.get<AuditLogsService>(AuditLogsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('lists page columns only and counts without loading bodies', async () => {
    const result = await service.findAll('org-1', { page: 1, limit: 10 });

    const selected = rowsQb.select.mock.calls[0][0] as string[];
    expect(selected).toEqual(
      expect.arrayContaining([
        'log.id',
        'log.operationType',
        'log.errorCode',
        'log.errorMessage',
        'log.createdAt',
        'actorUser.firstName',
      ]),
    );
    expect(selected.join(' ')).not.toMatch(/requestBody|responseBody|Headers/);
    expect(countQb.leftJoin).not.toHaveBeenCalled();
    expect(result.data).toEqual(
      expect.objectContaining({ total: 65000, rows: [{ id: 'log-1' }] }),
    );
  });
});
