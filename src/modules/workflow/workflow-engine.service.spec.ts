import { WorkflowEngineService } from './workflow-engine.service';
import { Roles } from '../../common/constants';

describe('WorkflowEngineService Assignee Resolution', () => {
  type QueryBuilderMock = {
    innerJoin: jest.Mock;
    select: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    getRawMany: jest.Mock;
  };

  let service: WorkflowEngineService;
  let orgUserRepositoryMock: {
    createQueryBuilder: jest.Mock<QueryBuilderMock, []>;
  };

  type ServiceParams = ConstructorParameters<typeof WorkflowEngineService>;

  beforeEach(() => {
    // Mock the queryBuilder used in filterUserIdsByAssigneeRole and resolveAssigneeUserIds
    orgUserRepositoryMock = {
      createQueryBuilder: jest.fn().mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawMany: jest.fn(),
      }),
    };

    // Instantiate with minimal required mocks for these specific private methods
    service = new WorkflowEngineService(
      {} as unknown as ServiceParams[0], // 1. workflowRepository
      {} as unknown as ServiceParams[1], // 2. workflowLogRepository
      {} as unknown as ServiceParams[2], // 3. workflowScheduledJobRepository
      {} as unknown as ServiceParams[3], // 4. notificationTemplateRepository
      {} as unknown as ServiceParams[4], // 5. formTemplateRepository
      {} as unknown as ServiceParams[5], // 6. formTemplateVersionRepository
      {} as unknown as ServiceParams[6], // 7. formSubmissionRepository
      {} as unknown as ServiceParams[7], // 8. tagAssignmentRepository
      {} as unknown as ServiceParams[8], // 9. workflowDeliveryLogRepository
      {} as unknown as ServiceParams[9], // 10. actionItemRepository
      {} as unknown as ServiceParams[10], // 11. visitRepository
      {} as unknown as ServiceParams[11], // 12. userRepository
      {} as unknown as ServiceParams[12], // 13. patientRepository
      {} as unknown as ServiceParams[13], // 14. careCoordinatorRepository
      {} as unknown as ServiceParams[14], // 15. groupRepository
      {} as unknown as ServiceParams[15], // 16. groupMemberRepository
      orgUserRepositoryMock as unknown as ServiceParams[16], // 17. orgUserRepository
      {} as unknown as ServiceParams[17], // 18. caregiverPatientRepository
      {} as unknown as ServiceParams[18], // 19. careCoordinatorPatientRepository
      {} as unknown as ServiceParams[19], // 20. notificationService
      {} as unknown as ServiceParams[20], // 21. mailService
      {} as unknown as ServiceParams[21], // 22. configService
      {} as unknown as ServiceParams[22], // 23. chatThreadService
    );
  });

  describe('filterUserIdsByAssigneeRole', () => {
    it('should return empty if candidateIds is empty', async () => {
      const result = await service['filterUserIdsByAssigneeRole'](
        'org1',
        'DSP',
        [],
      );
      expect(result).toEqual([]);
    });

    it('should filter candidateIds based on SUPERADMIN role', async () => {
      const qb = orgUserRepositoryMock.createQueryBuilder();
      qb.getRawMany.mockResolvedValue([{ id: 'u1' }]);

      const result = await service['filterUserIdsByAssigneeRole'](
        'org1',
        'SUPERADMIN',
        ['u1', 'u2'],
      );

      expect(qb.andWhere).toHaveBeenCalledWith('r.slug IN (:...slugs)', {
        slugs: [Roles.SUPERADMIN],
      });
      expect(result).toEqual(['u1']);
    });

    it('should filter candidateIds based on ADMIN role (Admin + Superadmin)', async () => {
      const qb = orgUserRepositoryMock.createQueryBuilder();
      qb.getRawMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);

      const result = await service['filterUserIdsByAssigneeRole'](
        'org1',
        'ADMIN',
        ['u1', 'u2', 'u3'],
      );

      expect(qb.andWhere).toHaveBeenCalledWith('r.slug IN (:...slugs)', {
        slugs: [Roles.ADMIN, Roles.SUPERADMIN],
      });
      expect(result).toEqual(['u1', 'u2']);
    });
  });

  describe('resolveAssigneeUserIds', () => {
    it('should return DSP specifically from context visit if available', async () => {
      const context = { visit: { dspId: 'dsp-123' } as never };
      const result = await service['resolveAssigneeUserIds'](
        'org1',
        'DSP',
        context,
      );
      expect(result).toEqual(['dsp-123']);
    });

    it('should resolve SUPERADMIN users across the org', async () => {
      const context = {};
      const qb = orgUserRepositoryMock.createQueryBuilder();
      qb.getRawMany.mockResolvedValue([{ id: 'sa1' }, { id: 'sa2' }]);

      const result = await service['resolveAssigneeUserIds'](
        'org1',
        'SUPERADMIN',
        context,
      );

      expect(qb.andWhere).toHaveBeenCalledWith('r.slug IN (:...slugs)', {
        slugs: [Roles.SUPERADMIN],
      });
      expect(result).toEqual(['sa1', 'sa2']);
    });

    it('should resolve ADMIN users (Admin + Superadmin) across the org', async () => {
      const context = {};
      const qb = orgUserRepositoryMock.createQueryBuilder();
      qb.getRawMany.mockResolvedValue([{ id: 'a1' }, { id: 'sa1' }]);

      const result = await service['resolveAssigneeUserIds'](
        'org1',
        'ADMIN',
        context,
      );

      expect(qb.andWhere).toHaveBeenCalledWith('r.slug IN (:...slugs)', {
        slugs: [Roles.ADMIN, Roles.SUPERADMIN],
      });
      expect(result).toEqual(['a1', 'sa1']);
    });
  });

  describe('shift documentation enrichment', () => {
    it('computes days incomplete from documentationIncompleteAt', () => {
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const enriched = service['enrichVisitSubject']({
        documentationIncompleteAt: twoDaysAgo.toISOString(),
      });
      expect(enriched.daysIncomplete).toBeGreaterThanOrEqual(2);
    });

    it('returns zero days when incomplete timestamp is missing', () => {
      const enriched = service['enrichVisitSubject']({});
      expect(enriched.daysIncomplete).toBe(0);
    });
  });
});
