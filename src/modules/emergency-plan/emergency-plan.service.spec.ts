import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  EmergencyPlanService,
  isCurrentEmergencyPlan,
} from './emergency-plan.service';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
  EmergencyPlanStatus,
} from './entities/emergency-plan.entity';

const ORG = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const OTHER_ORG = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const ACTOR = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const CLIENT_A = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const CLIENT_B = 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const FILE_ID = 'ffffffff-ffff-4fff-ffff-ffffffffffff';
const SUB_ID = '11111111-1111-4111-8111-111111111111';
const TEMPLATE_ID = '22222222-2222-4222-8222-222222222222';
const PLAN_ID = '33333333-3333-4333-8333-333333333333';

describe('EmergencyPlanService', () => {
  const planRepo = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((row: object) => row),
    save: jest.fn((row: { id?: string }) =>
      Promise.resolve({
        ...row,
        id: row.id ?? PLAN_ID,
      }),
    ),
    softRemove: jest.fn((row: object) => Promise.resolve(row)),
  };
  const patientRepo = {
    find: jest.fn(),
  };
  const submissionRepo = {
    findOne: jest.fn(),
  };
  const fileRepo = {
    findOne: jest.fn(),
  };

  let service: EmergencyPlanService;

  const qb = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    planRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getMany.mockResolvedValue([]);
    patientRepo.find.mockResolvedValue([]);
    service = new EmergencyPlanService(
      planRepo as never,
      patientRepo as never,
      submissionRepo as never,
      fileRepo as never,
    );
  });

  describe('create — FORM', () => {
    it('rejects blank name', async () => {
      await expect(
        service.create(ORG, ACTOR, {
          name: '   ',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects CLIENTS scope with no clientIds', async () => {
      await expect(
        service.create(ORG, ACTOR, {
          name: 'Plan',
          scope: EmergencyPlanScope.CLIENTS,
          clientIds: [],
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
        }),
      ).rejects.toThrow(/at least one client/i);
    });

    it('rejects client ids outside the org', async () => {
      patientRepo.find.mockResolvedValue([{ id: CLIENT_A }]);
      await expect(
        service.create(ORG, ACTOR, {
          name: 'Plan',
          scope: EmergencyPlanScope.CLIENTS,
          clientIds: [CLIENT_A, CLIENT_B],
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
        }),
      ).rejects.toThrow(/invalid/i);
    });

    it('rejects missing form submission', async () => {
      submissionRepo.findOne.mockResolvedValue(null);
      await expect(
        service.create(ORG, ACTOR, {
          name: 'Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('creates a global form plan and clears clientIds', async () => {
      submissionRepo.findOne.mockResolvedValue({
        id: SUB_ID,
        templateId: TEMPLATE_ID,
      });
      planRepo.findOne.mockResolvedValue({
        id: PLAN_ID,
        orgId: ORG,
        name: 'Global Plan',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.FORM,
        templateId: TEMPLATE_ID,
        formSubmissionId: SUB_ID,
        fileId: null,
        template: { id: TEMPLATE_ID, name: 'T' },
        formSubmission: { id: SUB_ID, data: {}, templateVersion: null },
        file: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.create(ORG, ACTOR, {
        name: ' Global Plan ',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [CLIENT_A],
        sourceType: EmergencyPlanSourceType.FORM,
        formSubmissionId: SUB_ID,
      });

      expect(planRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Global Plan',
          scope: EmergencyPlanScope.GLOBAL,
          clientIds: [],
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
          fileId: null,
        }),
      );
      expect(result.data).toEqual(
        expect.objectContaining({
          id: PLAN_ID,
          clients: [],
        }),
      );
    });
  });

  describe('create — DOCUMENT / PDF only', () => {
    it('rejects missing fileId', async () => {
      await expect(
        service.create(ORG, ACTOR, {
          name: 'PDF Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
        }),
      ).rejects.toThrow(/File is required/i);
    });

    it('rejects file from another org', async () => {
      fileRepo.findOne.mockResolvedValue(null);
      await expect(
        service.create(ORG, ACTOR, {
          name: 'PDF Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
          fileId: FILE_ID,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(fileRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: FILE_ID, orgId: ORG }),
        }),
      );
      void OTHER_ORG;
    });

    it('rejects non-PDF mime (png)', async () => {
      fileRepo.findOne.mockResolvedValue({
        id: FILE_ID,
        mimeType: 'image/png',
        originalFilename: 'plan.png',
      });
      await expect(
        service.create(ORG, ACTOR, {
          name: 'PDF Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
          fileId: FILE_ID,
        }),
      ).rejects.toThrow(/must be a PDF/i);
    });

    it('rejects office doc disguised with wrong mime', async () => {
      fileRepo.findOne.mockResolvedValue({
        id: FILE_ID,
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalFilename: 'plan.docx',
      });
      await expect(
        service.create(ORG, ACTOR, {
          name: 'PDF Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
          fileId: FILE_ID,
        }),
      ).rejects.toThrow(/must be a PDF/i);
    });

    it('rejects image renamed to .pdf when mime is not pdf', async () => {
      fileRepo.findOne.mockResolvedValue({
        id: FILE_ID,
        mimeType: 'image/jpeg',
        originalFilename: 'fake.pdf',
      });
      await expect(
        service.create(ORG, ACTOR, {
          name: 'PDF Plan',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
          fileId: FILE_ID,
        }),
      ).rejects.toThrow(/must be a PDF/i);
    });

    it('accepts legacy row with empty mime and .pdf extension', async () => {
      fileRepo.findOne.mockResolvedValue({
        id: FILE_ID,
        mimeType: null,
        originalFilename: 'legacy-plan.pdf',
      });
      planRepo.findOne.mockResolvedValue({
        id: PLAN_ID,
        orgId: ORG,
        name: 'PDF Plan',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        templateId: null,
        formSubmissionId: null,
        fileId: FILE_ID,
        template: null,
        formSubmission: null,
        file: {
          id: FILE_ID,
          originalFilename: 'legacy-plan.pdf',
          mimeType: null,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.create(ORG, ACTOR, {
        name: 'PDF Plan',
        scope: EmergencyPlanScope.GLOBAL,
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        fileId: FILE_ID,
      });
      expect(result.data).toEqual(expect.objectContaining({ id: PLAN_ID }));
    });

    it('accepts application/pdf', async () => {
      fileRepo.findOne.mockResolvedValue({
        id: FILE_ID,
        mimeType: 'application/pdf',
        originalFilename: 'plan.pdf',
      });
      planRepo.findOne.mockResolvedValue({
        id: PLAN_ID,
        orgId: ORG,
        name: 'PDF Plan',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        templateId: null,
        formSubmissionId: null,
        fileId: FILE_ID,
        template: null,
        formSubmission: null,
        file: {
          id: FILE_ID,
          originalFilename: 'plan.pdf',
          mimeType: 'application/pdf',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.create(ORG, ACTOR, {
        name: 'PDF Plan',
        scope: EmergencyPlanScope.GLOBAL,
        sourceType: EmergencyPlanSourceType.DOCUMENT,
        fileId: FILE_ID,
      });

      expect(planRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          fileId: FILE_ID,
          formSubmissionId: null,
          sourceType: EmergencyPlanSourceType.DOCUMENT,
        }),
      );
      expect(result.data).toEqual(expect.objectContaining({ id: PLAN_ID }));
    });
  });

  describe('findAll / findOne', () => {
    it('scopes list to org and attaches client names', async () => {
      qb.getMany.mockResolvedValue([
        {
          id: PLAN_ID,
          orgId: ORG,
          name: 'Client Plan',
          scope: EmergencyPlanScope.CLIENTS,
          clientIds: [CLIENT_A, CLIENT_B],
          sourceType: EmergencyPlanSourceType.FORM,
          template: null,
          formSubmission: null,
          file: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      patientRepo.find.mockResolvedValue([
        { id: CLIENT_A, firstName: 'Ada', lastName: 'Lovelace' },
        { id: CLIENT_B, firstName: 'Alan', lastName: 'Turing' },
      ]);

      const result = await service.findAll(ORG);
      expect(result.data[0].clients).toEqual([
        { id: CLIENT_A, firstName: 'Ada', lastName: 'Lovelace' },
        { id: CLIENT_B, firstName: 'Alan', lastName: 'Turing' },
      ]);
    });

    it('404s when plan missing for org', async () => {
      planRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(PLAN_ID, ORG)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('current approved plan (RG-MOB-06)', () => {
    it('only offers APPROVED plans to the emergency button', async () => {
      await service.findFormPlansForClient(ORG, CLIENT_A);
      expect(qb.andWhere).toHaveBeenCalledWith(
        'plan.status = :approvedStatus',
        { approvedStatus: EmergencyPlanStatus.APPROVED },
      );
    });

    it('only returns APPROVED plans for the offline cache', async () => {
      await service.findCurrentPlansForClients(ORG, [CLIENT_A]);
      expect(qb.andWhere).toHaveBeenCalledWith(
        'plan.status = :approvedStatus',
        { approvedStatus: EmergencyPlanStatus.APPROVED },
      );
    });

    it('isCurrentEmergencyPlan rejects withdrawn, superseded and deleted plans', () => {
      expect(
        isCurrentEmergencyPlan({ status: EmergencyPlanStatus.APPROVED }),
      ).toBe(true);
      expect(isCurrentEmergencyPlan({ status: null })).toBe(true);
      expect(
        isCurrentEmergencyPlan({ status: EmergencyPlanStatus.WITHDRAWN }),
      ).toBe(false);
      expect(
        isCurrentEmergencyPlan({ status: EmergencyPlanStatus.SUPERSEDED }),
      ).toBe(false);
      expect(
        isCurrentEmergencyPlan({
          status: EmergencyPlanStatus.APPROVED,
          deletedAt: new Date(),
        }),
      ).toBe(false);
    });

    it('marks the replaced plan SUPERSEDED when a new version is created', async () => {
      const previous = {
        id: 'old-plan',
        orgId: ORG,
        name: 'Fall plan',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        status: EmergencyPlanStatus.APPROVED,
        version: 1,
        supersededByPlanId: null,
      };
      submissionRepo.findOne.mockResolvedValue({
        id: SUB_ID,
        templateId: TEMPLATE_ID,
      });
      planRepo.findOne
        .mockResolvedValueOnce(previous)
        .mockResolvedValue({
          id: PLAN_ID,
          orgId: ORG,
          name: 'Fall plan v2',
          scope: EmergencyPlanScope.GLOBAL,
          clientIds: [],
          sourceType: EmergencyPlanSourceType.FORM,
          status: EmergencyPlanStatus.APPROVED,
          version: 2,
          template: null,
          formSubmission: null,
          file: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });

      const result = await service.create(ORG, ACTOR, {
        name: 'Fall plan v2',
        scope: EmergencyPlanScope.GLOBAL,
        sourceType: EmergencyPlanSourceType.FORM,
        formSubmissionId: SUB_ID,
        supersedesPlanId: 'old-plan',
      });

      expect(planRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Fall plan v2',
          status: EmergencyPlanStatus.APPROVED,
          version: 2,
        }),
      );
      expect(planRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'old-plan',
          status: EmergencyPlanStatus.SUPERSEDED,
          supersededByPlanId: PLAN_ID,
        }),
      );
      expect(result.data).toEqual(
        expect.objectContaining({ id: PLAN_ID, isCurrent: true }),
      );
    });

    it('rejects superseding a plan that is not approved', async () => {
      submissionRepo.findOne.mockResolvedValue({
        id: SUB_ID,
        templateId: TEMPLATE_ID,
      });
      planRepo.findOne.mockResolvedValue({
        id: 'old-plan',
        orgId: ORG,
        status: EmergencyPlanStatus.WITHDRAWN,
      });

      await expect(
        service.create(ORG, ACTOR, {
          name: 'New',
          scope: EmergencyPlanScope.GLOBAL,
          sourceType: EmergencyPlanSourceType.FORM,
          formSubmissionId: SUB_ID,
          supersedesPlanId: 'old-plan',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('update / remove', () => {
    it('withdraws a plan and bumps its version so caches see the change', async () => {
      const plan = {
        id: PLAN_ID,
        orgId: ORG,
        name: 'Fall plan',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        status: EmergencyPlanStatus.APPROVED,
        version: 2,
        statusChangedAt: null,
      };
      planRepo.findOne.mockResolvedValue(plan);

      await service.update(PLAN_ID, ORG, ACTOR, {
        status: EmergencyPlanStatus.WITHDRAWN,
      });

      expect(planRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PLAN_ID,
          status: EmergencyPlanStatus.WITHDRAWN,
          version: 3,
          statusChangedAt: expect.any(Date),
        }),
      );
    });

    it('refuses to reactivate a superseded plan', async () => {
      planRepo.findOne.mockResolvedValue({
        id: PLAN_ID,
        orgId: ORG,
        name: 'Old',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
        status: EmergencyPlanStatus.SUPERSEDED,
        version: 1,
      });
      await expect(
        service.update(PLAN_ID, ORG, ACTOR, {
          status: EmergencyPlanStatus.APPROVED,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
    it('rejects emptying name on update', async () => {
      planRepo.findOne.mockResolvedValue({
        id: PLAN_ID,
        orgId: ORG,
        name: 'Old',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
      });
      await expect(
        service.update(PLAN_ID, ORG, ACTOR, { name: '  ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('soft-deletes existing plan', async () => {
      const plan = {
        id: PLAN_ID,
        orgId: ORG,
        name: 'Old',
        scope: EmergencyPlanScope.GLOBAL,
        clientIds: [],
      };
      planRepo.findOne.mockResolvedValue(plan);
      const result = await service.remove(PLAN_ID, ORG, ACTOR);
      expect(planRepo.softRemove).toHaveBeenCalled();
      expect(result.data).toEqual({ id: PLAN_ID });
    });
  });
});
