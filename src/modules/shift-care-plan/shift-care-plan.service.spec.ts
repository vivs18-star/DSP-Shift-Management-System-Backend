import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ShiftCarePlanService } from './shift-care-plan.service';
import { ShiftCarePlanSnapshot } from './entities/shift-care-plan-snapshot.entity';
import {
  ShiftCarePlanItem,
  ShiftCarePlanItemStatus,
} from './entities/shift-care-plan-item.entity';
import {
  Visit,
  DocumentationStatus,
} from '@modules/visit/entities/visit.entity';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';
import {
  SystemConfig,
  SystemConfigCategory,
} from '@modules/system-config/entities/system-config.entity';
import { ShiftCarePlanItemAudit } from './entities/shift-care-plan-item-audit.entity';

describe('ShiftCarePlanService', () => {
  let service: ShiftCarePlanService;
  let snapshotRepo: {
    findOne: jest.Mock;
    findOneOrFail: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
  };
  let itemRepo: {
    findOne: jest.Mock;
    findOneOrFail: jest.Mock;
    find: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let visitRepo: {
    findOne: jest.Mock;
    update: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let dataSource: { transaction: jest.Mock };
  let systemConfigRepo: { find: jest.Mock };
  let actionItemService: {
    createShiftDocumentationIncompleteAlerts: jest.Mock;
    resolveShiftDocumentationIncompleteAlerts: jest.Mock;
    resolveIncompleteShiftEscalations: jest.Mock;
  };
  let eventEmitter: { emit: jest.Mock };
  let shiftSummaryClient: { rephraseText: jest.Mock };
  let incidentKeywordScanService: { scanAndAlert: jest.Mock };

  const user: AuthTokenPayload = {
    id: 'dsp-1',
    org_id: 'org-1',
    role: Roles.DSP,
  };

  beforeEach(() => {
    snapshotRepo = {
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
    };
    itemRepo = {
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    visitRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'visit-1',
        orgId: 'org-1',
        dspId: 'dsp-1',
        clientId: 'client-1',
        endedAt: null,
      }),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    systemConfigRepo = { find: jest.fn().mockResolvedValue([]) };
    dataSource = {
      transaction: jest.fn((cb: (m: unknown) => unknown) =>
        cb({
          getRepository: (entity: unknown) => {
            if (entity === ShiftCarePlanSnapshot) return snapshotRepo;
            if (entity === ShiftCarePlanItem) return itemRepo;
            if (entity === Visit) return visitRepo;
            if (entity === SystemConfig) return systemConfigRepo;
            if (entity === ShiftCarePlanItemAudit) return { insert: jest.fn() };
            return { insert: jest.fn(), find: jest.fn() };
          },
        }),
      ),
    };
    actionItemService = {
      createShiftDocumentationIncompleteAlerts: jest.fn(),
      resolveShiftDocumentationIncompleteAlerts: jest.fn(),
      resolveIncompleteShiftEscalations: jest.fn(),
    };
    eventEmitter = { emit: jest.fn() };
    shiftSummaryClient = {
      rephraseText: jest.fn(),
    };
    incidentKeywordScanService = {
      scanAndAlert: jest.fn().mockResolvedValue(undefined),
    };

    service = new ShiftCarePlanService(
      snapshotRepo as never,
      itemRepo as never,
      { find: jest.fn() } as never,
      visitRepo as never,
      dataSource as never,
      actionItemService as never,
      eventEmitter as never,
      shiftSummaryClient as never,
      incidentKeywordScanService as never,
      {
        mergeSummariesIntoNotes: jest
          .fn()
          .mockImplementation((_visitId: string, notes: string) =>
            Promise.resolve(notes),
          ),
      } as never,
    );
  });

  describe('updateItem', () => {
    const itemFixture = {
      id: 'item-1',
      visitId: 'visit-1',
      visit: { id: 'visit-1', orgId: 'org-1', dspId: 'dsp-1', endedAt: null },
      clientUpdatedAt: new Date('2026-01-01T00:00:00Z'),
      commentRequired: false,
    } as unknown as ShiftCarePlanItem;

    it('accepts SKIPPED without comment (skipped items need no documentation)', async () => {
      itemRepo.findOne.mockResolvedValue({
        ...itemFixture,
        commentRequired: true,
      });
      itemRepo.findOneOrFail.mockResolvedValue({ id: 'item-1' });
      await service.updateItem(
        'item-1',
        {
          status: ShiftCarePlanItemStatus.SKIPPED,
          clientUpdatedAt: '2026-01-02T00:00:00Z',
          comment: '',
        },
        user,
      );
      expect(itemRepo.update).toHaveBeenCalledWith(
        { id: 'item-1' },
        expect.objectContaining({ status: ShiftCarePlanItemStatus.SKIPPED }),
      );
    });

    it('maps checked=true to COMPLETED and checked=false to PENDING', async () => {
      itemRepo.findOne.mockResolvedValue(itemFixture);
      itemRepo.findOneOrFail.mockResolvedValue({ id: 'item-1' });
      await service.updateItem(
        'item-1',
        { checked: true, clientUpdatedAt: '2026-01-02T00:00:00Z' },
        user,
      );
      expect(itemRepo.update).toHaveBeenLastCalledWith(
        { id: 'item-1' },
        expect.objectContaining({
          status: ShiftCarePlanItemStatus.COMPLETED,
          completedByUserId: 'dsp-1',
        }),
      );

      await service.updateItem(
        'item-1',
        { checked: false, clientUpdatedAt: '2026-01-03T00:00:00Z' },
        user,
      );
      expect(itemRepo.update).toHaveBeenLastCalledWith(
        { id: 'item-1' },
        expect.objectContaining({
          status: ShiftCarePlanItemStatus.PENDING,
          completedAt: null,
          completedByUserId: null,
        }),
      );
    });

    it('rejects COMPLETED without comment when commentRequired = true', async () => {
      itemRepo.findOne.mockResolvedValue({
        ...itemFixture,
        commentRequired: true,
      });
      await expect(
        service.updateItem(
          'item-1',
          {
            status: ShiftCarePlanItemStatus.COMPLETED,
            clientUpdatedAt: '2026-01-02T00:00:00Z',
            comment: '',
          },
          user,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('LWW: ignores incoming write with stale clientUpdatedAt', async () => {
      const fresh = {
        ...itemFixture,
        clientUpdatedAt: new Date('2026-01-05T00:00:00Z'),
      };
      itemRepo.findOne.mockResolvedValue(fresh);
      const result = await service.updateItem(
        'item-1',
        {
          status: ShiftCarePlanItemStatus.COMPLETED,
          clientUpdatedAt: '2026-01-04T00:00:00Z',
          comment: 'ok',
        },
        user,
      );
      expect(itemRepo.update).not.toHaveBeenCalled();
      expect(result).toBe(fresh);
    });
  });

  describe('generateAlignSuggestion', () => {
    const originalUrl = process.env.SHIFT_SUMMARY_URL;
    const originalApiKey = process.env.SHIFT_SUMMARY_API_KEY;

    afterEach(() => {
      if (originalUrl === undefined) delete process.env.SHIFT_SUMMARY_URL;
      else process.env.SHIFT_SUMMARY_URL = originalUrl;
      if (originalApiKey === undefined)
        delete process.env.SHIFT_SUMMARY_API_KEY;
      else process.env.SHIFT_SUMMARY_API_KEY = originalApiKey;
      jest.restoreAllMocks();
    });

    it('calls AI Assist when shift and visit notes are absent', async () => {
      process.env.SHIFT_SUMMARY_URL = 'http://shift-ai';
      process.env.SHIFT_SUMMARY_API_KEY = 'test-key';
      visitRepo.findOne.mockResolvedValue({
        id: 'visit-1',
        orgId: 'org-1',
        dspId: 'dsp-1',
        startedAt: null,
        notes: null,
      });
      const item = {
        id: 'item-1',
        visitId: 'visit-1',
        label: '100 mg medication',
        status: ShiftCarePlanItemStatus.COMPLETED,
        commentRequired: false,
        comment: null,
      } as ShiftCarePlanItem;
      itemRepo.findOne.mockResolvedValue(item);
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 502,
        json: jest
          .fn()
          .mockResolvedValue({ message: 'upstream test response' }),
      } as unknown as Response);

      const result = await service.generateAlignSuggestion(
        'visit-1',
        'item-1',
        user,
        ShiftCarePlanItemStatus.COMPLETED,
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        'http://shift-ai/api/v1/shift-care-plan-items/suggest',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            shift_id: 'visit-1',
            care_plan_item_ids: ['item-1'],
            care_plan_item_states: [
              {
                id: 'item-1',
                status: ShiftCarePlanItemStatus.COMPLETED,
              },
            ],
          }),
        }),
      );
      expect(result).toEqual({ suggestion: null, unresolved: true });
    });

    it('persists a skipped status and reason before requesting AI Assist', async () => {
      process.env.SHIFT_SUMMARY_URL = 'http://shift-ai';
      process.env.SHIFT_SUMMARY_API_KEY = 'test-key';
      const pendingItem = {
        id: 'item-1',
        visitId: 'visit-1',
        label: 'Physiotherapy',
        status: ShiftCarePlanItemStatus.PENDING,
        commentRequired: false,
        comment: null,
      } as ShiftCarePlanItem;
      const skippedItem = {
        ...pendingItem,
        status: ShiftCarePlanItemStatus.SKIPPED,
        comment: 'Client declined the activity',
      } as ShiftCarePlanItem;
      itemRepo.findOne
        .mockResolvedValueOnce(pendingItem)
        .mockResolvedValueOnce(skippedItem);
      const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => {
        expect(itemRepo.update).toHaveBeenCalledWith(
          { id: 'item-1' },
          expect.objectContaining({
            status: ShiftCarePlanItemStatus.SKIPPED,
            comment: 'Client declined the activity',
          }),
        );
        return Promise.resolve({
          ok: false,
          status: 502,
          json: jest
            .fn()
            .mockResolvedValue({ message: 'upstream test response' }),
        } as unknown as Response);
      });

      await service.generateAlignSuggestion(
        'visit-1',
        'item-1',
        user,
        ShiftCarePlanItemStatus.SKIPPED,
        'Client declined the activity',
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('sends the selected status when the stored row is still pending', async () => {
      process.env.SHIFT_SUMMARY_URL = 'http://shift-ai';
      process.env.SHIFT_SUMMARY_API_KEY = 'test-key';
      // commentRequired with no comment yet, so the row cannot be persisted first.
      const pendingItem = {
        id: 'item-1',
        visitId: 'visit-1',
        label: '650 mg dolo',
        status: ShiftCarePlanItemStatus.PENDING,
        commentRequired: true,
        comment: null,
      } as ShiftCarePlanItem;
      itemRepo.findOne.mockResolvedValue(pendingItem);
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 502,
        json: jest
          .fn()
          .mockResolvedValue({ message: 'upstream test response' }),
      } as unknown as Response);

      await service.generateAlignSuggestion(
        'visit-1',
        'item-1',
        user,
        ShiftCarePlanItemStatus.COMPLETED,
      );

      expect(itemRepo.update).not.toHaveBeenCalled();
      const requestInit = fetchSpy.mock.calls[0][1] as RequestInit;
      expect(JSON.parse(requestInit.body as string)).toEqual({
        shift_id: 'visit-1',
        care_plan_item_ids: ['item-1'],
        care_plan_item_states: [
          { id: 'item-1', status: ShiftCarePlanItemStatus.COMPLETED },
        ],
      });
    });
  });

  describe('getAutofillCandidate', () => {
    const hash = 'abc123';
    let priorVisitAndWhere: jest.Mock;
    const itemDefinition = {
      sourceLabelKey: 'label-1',
      label: 'Medication',
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
      intervalHours: null,
      timesPerDay: null,
      commentRequired: false,
    };

    const currentItem = {
      id: 'current-item-1',
      visitId: 'visit-1',
      ...itemDefinition,
      status: ShiftCarePlanItemStatus.PENDING,
      comment: null,
    } as ShiftCarePlanItem;

    const priorItem = {
      id: 'prior-item-1',
      visitId: 'visit-prior',
      ...itemDefinition,
      status: ShiftCarePlanItemStatus.COMPLETED,
      comment: 'Taken as prescribed',
    } as ShiftCarePlanItem;

    function mockPriorVisitQuery(priorVisit: Visit | null) {
      priorVisitAndWhere = jest.fn().mockReturnThis();
      visitRepo.createQueryBuilder.mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: priorVisitAndWhere,
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(priorVisit),
      });
    }

    beforeEach(() => {
      snapshotRepo.findOne
        .mockResolvedValueOnce({
          visitId: 'visit-1',
          sourceCarePlanLabelsHash: hash,
        })
        .mockResolvedValueOnce({
          visitId: 'visit-prior',
          sourceCarePlanLabelsHash: hash,
        });
      itemRepo.find
        .mockResolvedValueOnce([currentItem])
        .mockResolvedValueOnce([priorItem]);
    });

    it('returns eligible=false when no snapshot exists', async () => {
      snapshotRepo.findOne.mockReset();
      snapshotRepo.findOne.mockResolvedValue(null);
      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result).toMatchObject({ eligible: false });
    });

    it('names the gate that rejected the shift', async () => {
      snapshotRepo.findOne.mockReset();
      snapshotRepo.findOne.mockResolvedValue(null);
      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result).toEqual({
        eligible: false,
        reason: 'NO_CURRENT_SNAPSHOT',
      });
    });

    it('returns eligible=false when no prior completed visit exists', async () => {
      mockPriorVisitQuery(null);
      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result).toMatchObject({ eligible: false });
    });

    it('returns eligible=false when item definitions differ', async () => {
      itemRepo.find.mockReset();
      itemRepo.find.mockResolvedValueOnce([currentItem]).mockResolvedValueOnce([
        {
          ...priorItem,
          timesPerDay: 2,
        },
      ]);
      mockPriorVisitQuery({
        id: 'visit-prior',
        serviceType: 'wellness_check',
        notes: 'notes',
        clientPresent: true,
        clientPresentNote: 'yes',
        medicationReviewed: false,
        medicationReviewedNote: null,
        followUp: false,
        followUpNote: null,
        safetyCheck: true,
        safetyCheckNote: 'ok',
        status: SHIFT_STATUS.COMPLETED,
      } as Visit);

      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result).toMatchObject({ eligible: false });
    });

    it('reports differing item definitions', async () => {
      itemRepo.find.mockReset();
      itemRepo.find
        .mockResolvedValueOnce([currentItem])
        .mockResolvedValueOnce([{ ...priorItem, timesPerDay: 2 }]);
      mockPriorVisitQuery({
        id: 'visit-prior',
        notes: 'notes',
        status: SHIFT_STATUS.COMPLETED,
      } as Visit);

      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result.reason).toBe('ITEM_DEFINITIONS_DIFFER');
    });

    it('returns eligible=true with prefill payload on exact match', async () => {
      mockPriorVisitQuery({
        id: 'visit-prior',
        serviceType: 'wellness_check',
        notes: 'General notes',
        clientPresent: true,
        clientPresentNote: 'Present',
        medicationReviewed: true,
        medicationReviewedNote: 'Reviewed',
        followUp: false,
        followUpNote: null,
        safetyCheck: true,
        safetyCheckNote: 'Safe',
        status: SHIFT_STATUS.COMPLETED,
      } as Visit);

      const result = await service.getAutofillCandidate('visit-1', user);
      expect(result.eligible).toBe(true);
      expect(result.sourceVisitId).toBe('visit-prior');
      expect(result.visitPrefill).toMatchObject({
        serviceType: 'wellness_check',
        notes: 'General notes',
        clientPresent: true,
        medicationReviewed: true,
      });
      expect(result.itemPrefill).toEqual([
        {
          itemId: 'current-item-1',
          sourceLabelKey: 'label-1',
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: 'Taken as prescribed',
        },
      ]);
    });

    it('accepts any submitted prior shift, not only unapproved ones', async () => {
      mockPriorVisitQuery(null);
      await service.getAutofillCandidate('visit-1', user);

      const statusCall = priorVisitAndWhere.mock.calls.find(([clause]) =>
        String(clause).includes('visit.status'),
      );
      expect(statusCall?.[0]).toContain('IN (:...statuses)');
      expect(statusCall?.[1]).toEqual({
        statuses: [
          SHIFT_STATUS.COMPLETED,
          SHIFT_STATUS.IN_REVIEW,
          SHIFT_STATUS.APPROVED,
        ],
      });
    });

    it('rephrases general notes on the backend when rephraseNotes is true', async () => {
      const originalUrl = process.env.SHIFT_SUMMARY_URL;
      const originalApiKey = process.env.SHIFT_SUMMARY_API_KEY;
      process.env.SHIFT_SUMMARY_URL = 'http://shift-ai';
      process.env.SHIFT_SUMMARY_API_KEY = 'test-key';
      mockPriorVisitQuery({
        id: 'visit-prior',
        serviceType: 'wellness_check',
        notes: 'prior note text',
        clientPresent: false,
        clientPresentNote: null,
        medicationReviewed: false,
        medicationReviewedNote: null,
        followUp: false,
        followUpNote: null,
        safetyCheck: false,
        safetyCheckNote: null,
        status: SHIFT_STATUS.COMPLETED,
      } as Visit);
      shiftSummaryClient.rephraseText.mockResolvedValue({
        data: {
          original_text: 'prior note text',
          rephrased_text: 'Rephrased opening notes',
        },
      });

      const result = await service
        .getAutofillCandidate('visit-1', user, true)
        .finally(() => {
          if (originalUrl === undefined) delete process.env.SHIFT_SUMMARY_URL;
          else process.env.SHIFT_SUMMARY_URL = originalUrl;
          if (originalApiKey === undefined)
            delete process.env.SHIFT_SUMMARY_API_KEY;
          else process.env.SHIFT_SUMMARY_API_KEY = originalApiKey;
        });

      expect(shiftSummaryClient.rephraseText).toHaveBeenCalledWith(
        'prior note text',
        { orgId: 'org-1', userId: 'dsp-1' },
      );
      expect(result.visitPrefill?.notes).toBe('Rephrased opening notes');
      expect(result.notesRephrased).toBe(true);
      expect(result.notesRephraseFailed).toBe(false);
    });

    it('rejects access for another DSP shift', async () => {
      visitRepo.findOne.mockResolvedValue({
        id: 'visit-1',
        orgId: 'org-1',
        dspId: 'other-dsp',
      });
      await expect(
        service.getAutofillCandidate('visit-1', user),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('listPriorItemsForClient', () => {
    it('excludes shifts that represent no delivered care', async () => {
      const andWhere = jest.fn().mockReturnThis();
      itemRepo.createQueryBuilder.mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere,
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      });

      await service.listPriorItemsForClient('client-1', undefined, user);

      const statusCall = andWhere.mock.calls.find(([clause]) =>
        String(clause).includes('visit.status NOT IN'),
      );
      expect(statusCall?.[1]).toEqual({
        excludedStatuses: [
          SHIFT_STATUS.DRAFT,
          SHIFT_STATUS.CANCELLED,
          SHIFT_STATUS.SCHEDULED,
          SHIFT_STATUS.PENDING_CLOCKIN,
        ],
      });
    });

    it("does not filter by caregiver, so a colleague's completed daily task still counts", async () => {
      const andWhere = jest.fn().mockReturnThis();
      itemRepo.createQueryBuilder.mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere,
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      });

      await service.listPriorItemsForClient('client-1', undefined, user);

      const clauses = andWhere.mock.calls.map(([clause]) => String(clause));
      expect(clauses.some((c) => c.includes('caregiver_id'))).toBe(false);
    });
  });

  describe('computeDocumentationStatus', () => {
    function callWithItems(items: Partial<ShiftCarePlanItem>[]) {
      itemRepo.find.mockResolvedValueOnce(items);
      return service.computeDocumentationStatus('visit-1');
    }

    it('returns COMPLETE for visits with no items', async () => {
      const result = await callWithItems([]);
      expect(result).toBe(DocumentationStatus.COMPLETE);
    });

    it('returns INCOMPLETE when any item is PENDING', async () => {
      const result = await callWithItems([
        { status: ShiftCarePlanItemStatus.COMPLETED, commentRequired: false },
        { status: ShiftCarePlanItemStatus.PENDING, commentRequired: false },
      ]);
      expect(result).toBe(DocumentationStatus.INCOMPLETE);
    });

    it('returns COMPLETE when SKIPPED has empty comment (skipped needs no documentation)', async () => {
      const result = await callWithItems([
        {
          status: ShiftCarePlanItemStatus.SKIPPED,
          comment: '',
          commentRequired: true,
        },
      ]);
      expect(result).toBe(DocumentationStatus.COMPLETE);
    });

    it('returns INCOMPLETE when a required item is unchecked', async () => {
      systemConfigRepo.find.mockResolvedValueOnce([
        {
          metadata: {
            key: 'CHECKLIST',
            statusOptions: [{ key: 'PENDING', requireChange: false }],
          },
        },
      ]);
      const result = await callWithItems([
        {
          status: ShiftCarePlanItemStatus.PENDING,
          isRequired: true,
          category: 'CHECKLIST',
        },
      ]);
      expect(result).toBe(DocumentationStatus.INCOMPLETE);
    });

    it('returns INCOMPLETE when commentRequired COMPLETED has empty comment', async () => {
      const result = await callWithItems([
        {
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: '   ',
          commentRequired: true,
        },
      ]);
      expect(result).toBe(DocumentationStatus.INCOMPLETE);
    });

    it('returns COMPLETE when all items satisfied', async () => {
      const result = await callWithItems([
        {
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: 'done',
          commentRequired: true,
        },
        {
          status: ShiftCarePlanItemStatus.SKIPPED,
          comment: 'asleep',
          commentRequired: false,
        },
        {
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: null,
          commentRequired: false,
        },
      ]);
      expect(result).toBe(DocumentationStatus.COMPLETE);
    });

    describe('"If checked, show" linkage', () => {
      const catalog = [
        {
          id: 'opt-biting',
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'Biting Risk',
          metadata: { showWhenCheckedItemIds: ['opt-prevent'] },
        },
        {
          id: 'opt-prevent',
          category: SystemConfigCategory.CARE_PLAN_OPTION,
          label: 'Did you attempt to prevent it?',
          metadata: {},
        },
      ];

      it('ignores a required revealed item while its trigger is unchecked', async () => {
        systemConfigRepo.find.mockResolvedValueOnce(catalog);
        const result = await callWithItems([
          {
            id: 'item-biting',
            sourceLabelKey: 'label-biting',
            label: 'Biting Risk',
            status: ShiftCarePlanItemStatus.SKIPPED,
            completedAt: new Date(),
            commentRequired: false,
          },
          {
            id: 'item-prevent',
            sourceLabelKey: 'label-prevent',
            label: 'Did you attempt to prevent it?',
            status: ShiftCarePlanItemStatus.PENDING,
            isRequired: true,
            commentRequired: false,
          },
        ]);
        expect(result).toBe(DocumentationStatus.COMPLETE);
      });

      it('requires the revealed item once its trigger is checked', async () => {
        systemConfigRepo.find.mockResolvedValueOnce(catalog);
        const result = await callWithItems([
          {
            id: 'item-biting',
            sourceLabelKey: 'label-biting',
            label: 'Biting Risk',
            status: ShiftCarePlanItemStatus.COMPLETED,
            commentRequired: false,
          },
          {
            id: 'item-prevent',
            sourceLabelKey: 'label-prevent',
            label: 'Did you attempt to prevent it?',
            status: ShiftCarePlanItemStatus.PENDING,
            isRequired: true,
            commentRequired: false,
          },
        ]);
        expect(result).toBe(DocumentationStatus.INCOMPLETE);
      });
    });

    it('skips per-item notes in a one-summary category but requires the section summary', async () => {
      snapshotRepo.findOne.mockResolvedValueOnce({
        id: 'snap-1',
        oneSummaryCategories: ['CHECKLIST'],
        sectionSummaries: null,
      });
      const missing = await callWithItems([
        {
          category: 'CHECKLIST',
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: null,
          commentRequired: true,
        },
      ]);
      expect(missing).toBe(DocumentationStatus.INCOMPLETE);

      snapshotRepo.findOne.mockResolvedValueOnce({
        id: 'snap-1',
        oneSummaryCategories: ['CHECKLIST'],
        sectionSummaries: { CHECKLIST: 'Supported all of the above' },
      });
      const done = await callWithItems([
        {
          category: 'CHECKLIST',
          status: ShiftCarePlanItemStatus.COMPLETED,
          comment: null,
          commentRequired: true,
        },
      ]);
      expect(done).toBe(DocumentationStatus.COMPLETE);
    });
  });

  describe('one summary for entire section', () => {
    it('updateItem allows completing a one-summary item without a comment', async () => {
      itemRepo.findOne.mockResolvedValue({
        id: 'item-1',
        snapshotId: 'snap-1',
        visitId: 'visit-1',
        category: 'CHECKLIST',
        visit: { id: 'visit-1', orgId: 'org-1', dspId: 'dsp-1' },
        clientUpdatedAt: new Date('2026-01-01T00:00:00Z'),
        commentRequired: true,
      });
      itemRepo.findOneOrFail.mockResolvedValue({ id: 'item-1' });
      snapshotRepo.findOne.mockResolvedValue({
        id: 'snap-1',
        oneSummaryCategories: ['CHECKLIST'],
        sectionSummaries: null,
      });

      await service.updateItem(
        'item-1',
        {
          status: ShiftCarePlanItemStatus.COMPLETED,
          clientUpdatedAt: '2026-01-02T00:00:00Z',
          comment: '',
        },
        user,
      );

      expect(itemRepo.update).toHaveBeenCalledWith(
        { id: 'item-1' },
        expect.objectContaining({
          status: ShiftCarePlanItemStatus.COMPLETED,
        }),
      );
    });

    it('bulkUpsertSnapshot copies flagged categories into a new snapshot', async () => {
      snapshotRepo.findOne.mockResolvedValue(null);
      snapshotRepo.findOneOrFail.mockResolvedValue({ id: 'snap-1' });
      systemConfigRepo.find.mockResolvedValue([
        {
          isActive: true,
          category: SystemConfigCategory.CARE_PLAN_CATEGORY,
          metadata: { key: 'CHECKLIST', oneSummaryForSection: true },
        },
        {
          isActive: true,
          category: SystemConfigCategory.CARE_PLAN_CATEGORY,
          metadata: { key: 'GOALS' },
        },
      ]);

      await service.bulkUpsertSnapshot(
        {
          id: 'snap-1',
          visitId: 'visit-1',
          clientId: 'client-1',
          sourceCarePlanLabelsHash: 'hash',
          sectionSummaries: { CHECKLIST: ' Helped with all items ' },
          items: [],
        },
        user,
      );

      expect(snapshotRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          oneSummaryCategories: ['CHECKLIST'],
          sectionSummaries: { CHECKLIST: 'Helped with all items' },
        }),
      );
    });

    it('bulkUpsertSnapshot rejects a section summary for a category without the flag', async () => {
      snapshotRepo.findOne.mockResolvedValue({
        id: 'snap-1',
        sourceCarePlanLabelsHash: 'hash',
        oneSummaryCategories: ['CHECKLIST'],
        sectionSummaries: null,
      });

      await expect(
        service.bulkUpsertSnapshot(
          {
            id: 'snap-1',
            visitId: 'visit-1',
            clientId: 'client-1',
            sourceCarePlanLabelsHash: 'hash',
            sectionSummaries: { GOALS: 'Not allowed' },
            items: [],
          },
          user,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('clock-out checklist rules', () => {
    const baseItem = {
      visitId: 'visit-1',
      deletedAt: null,
      status: ShiftCarePlanItemStatus.PENDING,
    };

    it('blocks clock-out listing every unchecked required item', async () => {
      itemRepo.find.mockResolvedValueOnce([
        {
          ...baseItem,
          id: 'a',
          sourceLabelKey: 'k-a',
          label: 'Mobility',
          isRequired: true,
        },
        {
          ...baseItem,
          id: 'b',
          sourceLabelKey: 'k-b',
          label: 'Transferring and Positioning',
          isRequired: true,
        },
        {
          ...baseItem,
          id: 'c',
          sourceLabelKey: 'k-c',
          label: 'Optional thing',
          isRequired: false,
        },
        {
          ...baseItem,
          id: 'd',
          sourceLabelKey: 'k-d',
          label: 'Done required',
          isRequired: true,
          status: ShiftCarePlanItemStatus.COMPLETED,
        },
      ]);

      let error: unknown;
      try {
        await service.assertRequiredItemsChecked('visit-1');
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(BadRequestException);
      const body = (error as BadRequestException).getResponse() as {
        message: string;
        missingRequired: Array<{ id: string; label: string }>;
      };
      expect(body.message).toBe(
        'Missing required: Mobility, Transferring and Positioning',
      );
      expect(body.missingRequired).toEqual([
        { id: 'a', label: 'Mobility' },
        { id: 'b', label: 'Transferring and Positioning' },
      ]);
    });

    it('allows clock-out when all required items are checked', async () => {
      itemRepo.find.mockResolvedValueOnce([
        {
          ...baseItem,
          id: 'a',
          sourceLabelKey: 'k-a',
          label: 'Mobility',
          isRequired: true,
          status: ShiftCarePlanItemStatus.COMPLETED,
        },
        {
          ...baseItem,
          id: 'c',
          sourceLabelKey: 'k-c',
          label: 'Optional',
          isRequired: false,
        },
      ]);
      await expect(
        service.assertRequiredItemsChecked('visit-1'),
      ).resolves.toBeUndefined();
    });

    it('auto-skips unchecked optional items only', async () => {
      itemRepo.find.mockResolvedValueOnce([
        { ...baseItem, id: 'opt', isRequired: false },
        {
          ...baseItem,
          id: 'done',
          isRequired: false,
          status: ShiftCarePlanItemStatus.COMPLETED,
        },
        { ...baseItem, id: 'req', isRequired: true },
      ]);
      const count = await service.skipUncheckedOptionalItems(
        'visit-1',
        'dsp-1',
      );
      expect(count).toBe(1);
      expect(itemRepo.update).toHaveBeenCalledTimes(1);
      const [criteria, payload] = itemRepo.update.mock.calls[0] as [
        { id: { value: string[] } },
        Record<string, unknown>,
      ];
      expect(criteria.id.value).toEqual(['opt']);
      expect(payload).toMatchObject({
        status: ShiftCarePlanItemStatus.SKIPPED,
        completedByUserId: 'dsp-1',
      });
    });

    it('does nothing when there are no unchecked optional items', async () => {
      itemRepo.find.mockResolvedValueOnce([]);
      await expect(
        service.skipUncheckedOptionalItems('visit-1', 'dsp-1'),
      ).resolves.toBe(0);
      expect(itemRepo.update).not.toHaveBeenCalled();
    });
  });
});
