import { BadRequestException, ConflictException } from '@nestjs/common';
import { NotificatinEvent } from '@modules/notification/types';
import { HumanReviewService } from './human-review.service';
import {
  HumanReviewAction,
  HumanReviewItem,
  HumanReviewItemType,
  HumanReviewPriority,
  HumanReviewStatus,
} from './entities/human-review-item.entity';

const actor = { id: 'reviewer-1', orgId: 'org-1', role: 'ADMIN' };

/** `successResponse` widens its payload type; read it back as the item. */
function itemOf(result: unknown): HumanReviewItem {
  return (result as { data: HumanReviewItem }).data;
}

function bulkOf(result: unknown) {
  return (
    result as { data: { succeeded: string[]; failed: Array<{ id: string }> } }
  ).data;
}

function makeItem(overrides: Partial<HumanReviewItem> = {}): HumanReviewItem {
  return {
    id: 'item-1',
    orgId: 'org-1',
    itemType: HumanReviewItemType.AI_SUGGESTION,
    sourceType: 'ai-suggestion',
    sourceId: 'src-1',
    title: 'AI note for shift',
    summary: null,
    payload: null,
    priority: HumanReviewPriority.MEDIUM,
    status: HumanReviewStatus.PENDING,
    submittedById: 'dsp-1',
    assignedToId: null,
    assignedById: null,
    assignedAt: null,
    decidedById: null,
    decidedAt: null,
    decisionNote: null,
    dueAt: null,
    history: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as HumanReviewItem;
}

describe('HumanReviewService', () => {
  let service: HumanReviewService;
  let reviewRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
  };
  let userRepo: { findOne: jest.Mock };
  let orgUserRepo: { findOne: jest.Mock };
  let notificationService: { saveAndEmitNotification: jest.Mock };

  beforeEach(() => {
    reviewRepo = {
      findOne: jest.fn(),
      create: jest.fn((value: unknown) => value),
      save: jest.fn((value: unknown) =>
        Promise.resolve({ id: 'new-item', ...(value as object) }),
      ),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    userRepo = { findOne: jest.fn() };
    orgUserRepo = { findOne: jest.fn() };
    notificationService = {
      saveAndEmitNotification: jest.fn().mockResolvedValue({}),
    };
    service = new HumanReviewService(
      reviewRepo as never,
      userRepo as never,
      orgUserRepo as never,
      notificationService as never,
    );
  });

  describe('createReviewItem', () => {
    it('creates a pending item with a CREATED history entry', async () => {
      reviewRepo.findOne.mockResolvedValue(null);
      const item = await service.createReviewItem(
        'org-1',
        {
          itemType: HumanReviewItemType.DOCUMENTATION,
          sourceType: 'visit',
          sourceId: 'visit-1',
          title: '  Shift note needs review ',
        },
        'dsp-1',
      );
      expect(item.status).toBe(HumanReviewStatus.PENDING);
      expect(item.title).toBe('Shift note needs review');
      expect(item.priority).toBe(HumanReviewPriority.MEDIUM);
      expect(item.history).toHaveLength(1);
      expect(item.history[0].action).toBe(HumanReviewAction.CREATED);
      expect(reviewRepo.save).toHaveBeenCalledTimes(1);
    });

    it('returns the open item for the same source instead of a duplicate', async () => {
      const existing = makeItem();
      reviewRepo.findOne.mockResolvedValue(existing);
      const item = await service.createReviewItem('org-1', {
        itemType: HumanReviewItemType.AI_SUGGESTION,
        sourceType: 'ai-suggestion',
        sourceId: 'src-1',
        title: 'AI note for shift',
      });
      expect(item).toBe(existing);
      expect(reviewRepo.save).not.toHaveBeenCalled();
    });

    it('refuses to assign a DSP as reviewer', async () => {
      reviewRepo.findOne.mockResolvedValue(null);
      orgUserRepo.findOne.mockResolvedValue({ userId: 'dsp-2' });
      userRepo.findOne.mockResolvedValue({
        id: 'dsp-2',
        role: { slug: 'DSP' },
      });
      await expect(
        service.createReviewItem('org-1', {
          itemType: HumanReviewItemType.OTHER,
          sourceType: 'manual',
          title: 'Check this',
          assignedToId: 'dsp-2',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('decisions', () => {
    it('approves an item, stamps the decision and notifies the submitter', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      const result = itemOf(
        await service.approve(actor, 'item-1', 'Looks good'),
      );

      expect(result.status).toBe(HumanReviewStatus.APPROVED);
      expect(result.decidedById).toBe('reviewer-1');
      expect(result.decidedAt).toBeInstanceOf(Date);
      expect(result.decisionNote).toBe('Looks good');
      expect(reviewRepo.update).toHaveBeenCalledWith(
        { id: 'item-1', orgId: 'org-1', status: HumanReviewStatus.PENDING },
        expect.objectContaining({ status: HumanReviewStatus.APPROVED }),
      );
      expect(notificationService.saveAndEmitNotification).toHaveBeenCalledWith(
        'dsp-1',
        expect.objectContaining({
          event: NotificatinEvent.HUMAN_REVIEW_UPDATE,
        }),
      );
      const last = result.history[result.history.length - 1];
      expect(last).toEqual(
        expect.objectContaining({
          action: HumanReviewAction.APPROVED,
          fromStatus: HumanReviewStatus.PENDING,
          toStatus: HumanReviewStatus.APPROVED,
          actorId: 'reviewer-1',
        }),
      );
    });

    it('requires a note to reject', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      await expect(service.reject(actor, 'item-1', '  ')).rejects.toThrow(
        BadRequestException,
      );
      expect(reviewRepo.update).not.toHaveBeenCalled();
    });

    it('cannot decide an item that is already final', async () => {
      reviewRepo.findOne.mockResolvedValue(
        makeItem({ status: HumanReviewStatus.APPROVED }),
      );
      await expect(
        service.reject(actor, 'item-1', 'Changed my mind'),
      ).rejects.toThrow(BadRequestException);
      expect(reviewRepo.update).not.toHaveBeenCalled();
    });

    it('reports a conflict when another reviewer decided first', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      reviewRepo.update.mockResolvedValue({ affected: 0 });
      await expect(service.approve(actor, 'item-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('does not fail the decision when the notification fails', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      notificationService.saveAndEmitNotification.mockRejectedValue(
        new Error('socket down'),
      );
      const result = itemOf(await service.approve(actor, 'item-1'));
      expect(result.status).toBe(HumanReviewStatus.APPROVED);
    });
  });

  describe('start and assign', () => {
    it('starting an unassigned item claims it for the reviewer', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      const result = itemOf(await service.start(actor, 'item-1'));
      expect(result.status).toBe(HumanReviewStatus.IN_REVIEW);
      expect(result.assignedToId).toBe('reviewer-1');
    });

    it('assigns a reviewer and notifies them', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      orgUserRepo.findOne.mockResolvedValue({ userId: 'cc-1' });
      userRepo.findOne.mockResolvedValue({
        id: 'cc-1',
        role: { slug: 'CARE_COORDINATOR' },
      });
      const result = itemOf(
        await service.assign(actor, 'item-1', { assigneeId: 'cc-1' }),
      );
      expect(result.assignedToId).toBe('cc-1');
      expect(result.status).toBe(HumanReviewStatus.PENDING);
      expect(notificationService.saveAndEmitNotification).toHaveBeenCalledWith(
        'cc-1',
        expect.objectContaining({
          event: NotificatinEvent.HUMAN_REVIEW_UPDATE,
        }),
      );
    });

    it('refuses an assignee outside the organization', async () => {
      reviewRepo.findOne.mockResolvedValue(makeItem());
      orgUserRepo.findOne.mockResolvedValue(null);
      await expect(
        service.assign(actor, 'item-1', { assigneeId: 'other-org-user' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('bulkDecide', () => {
    it('reports per-item success and failure', async () => {
      const items: Record<string, HumanReviewItem> = {
        ok: makeItem({ id: 'ok' }),
        done: makeItem({ id: 'done', status: HumanReviewStatus.REJECTED }),
      };
      reviewRepo.findOne.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve(items[where.id] ?? null),
      );
      const result = bulkOf(
        await service.bulkDecide(
          actor,
          ['ok', 'done', 'missing', 'ok'],
          HumanReviewAction.APPROVED,
        ),
      );
      expect(result.succeeded).toEqual(['ok']);
      expect(result.failed.map((f) => f.id)).toEqual(['done', 'missing']);
    });
  });
});
