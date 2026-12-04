import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { ActivityLogsService } from './activity-logs.service';
import { ActivityLog } from './entities/activity-logs.entity';

describe('ActivityLogsService', () => {
  let service: ActivityLogsService;
  const qb = {
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    getOne: jest.fn(),
  };

  beforeEach(async () => {
    qb.select.mockClear();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ActivityLogsService,
        {
          provide: getRepositoryToken(ActivityLog),
          useValue: { createQueryBuilder: jest.fn().mockReturnValue(qb) },
        },
        { provide: AppLogger, useValue: {} },
      ],
    }).compile();

    service = module.get<ActivityLogsService>(ActivityLogsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('selects only safe actor fields for list queries', async () => {
    await service.findAll('org-1', {});

    const selected = qb.select.mock.calls[0][0] as string[];
    expect(selected).toEqual(
      expect.arrayContaining([
        'actorUser.id',
        'actorUser.firstName',
        'actorUser.lastName',
        'role.slug',
      ]),
    );
    expect(selected.join(' ')).not.toMatch(
      /actorUser\.password|actorUser\.email/,
    );
  });
});
