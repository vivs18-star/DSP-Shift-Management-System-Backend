import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { Roles } from '@common/constants';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { NotificationService } from '@modules/notification/notification.service';
import { NotificatinEvent } from '@modules/notification/types';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  HumanReviewAction,
  HumanReviewHistoryEntry,
  HumanReviewItem,
  HumanReviewItemType,
  HumanReviewPriority,
  HumanReviewStatus,
} from './entities/human-review-item.entity';
import {
  AssignHumanReviewItemDto,
  CreateHumanReviewItemDto,
  ListHumanReviewItemsDto,
} from './dto/human-review.dto';
import {
  DECISION_ACTIONS,
  NOTE_REQUIRED_ACTIONS,
  OPEN_REVIEW_STATUSES,
  ReviewTransitionAction,
  canTransition,
  nextStatus,
} from './human-review.transitions';

export type ReviewActor = {
  id: string;
  orgId: string;
  role?: string | null;
};

/** Input for producers (other modules) that push items into the queue. */
export type CreateReviewItemInput = {
  itemType: HumanReviewItemType;
  sourceType: string;
  sourceId?: string | null;
  title: string;
  summary?: string | null;
  payload?: Record<string, unknown> | null;
  priority?: HumanReviewPriority;
  assignedToId?: string | null;
  dueAt?: Date | string | null;
};

/** Roles that may never be given review work. */
const NON_REVIEWER_ROLE_SLUGS: readonly string[] = [
  Roles.DSP,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
  'CLIENT',
];

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const SORT_COLUMNS: Record<string, string> = {
  createdAt: 'item.createdAt',
  updatedAt: 'item.updatedAt',
  priority: 'item.priority',
  status: 'item.status',
  dueAt: 'item.dueAt',
  title: 'item.title',
  decidedAt: 'item.decidedAt',
};

const ACTION_LABELS: Record<ReviewTransitionAction, string> = {
  [HumanReviewAction.ASSIGNED]: 'assigned',
  [HumanReviewAction.STARTED]: 'started',
  [HumanReviewAction.ESCALATED]: 'escalated',
  [HumanReviewAction.APPROVED]: 'approved',
  [HumanReviewAction.REJECTED]: 'rejected',
  [HumanReviewAction.CANCELLED]: 'cancelled',
};

const ACTION_VERBS: Record<ReviewTransitionAction, string> = {
  [HumanReviewAction.ASSIGNED]: 'assign',
  [HumanReviewAction.STARTED]: 'start',
  [HumanReviewAction.ESCALATED]: 'escalate',
  [HumanReviewAction.APPROVED]: 'approve',
  [HumanReviewAction.REJECTED]: 'reject',
  [HumanReviewAction.CANCELLED]: 'cancel',
};

@Injectable()
export class HumanReviewService {
  private readonly logger = new Logger(HumanReviewService.name);

  constructor(
    @InjectRepository(HumanReviewItem)
    private readonly reviewRepo: Repository<HumanReviewItem>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepo: Repository<OrgUser>,
    private readonly notificationService: NotificationService,
  ) {}

  actorFromUser(user: AuthTokenPayload): ReviewActor {
    if (!user?.id || !user.org_id) {
      throw new ForbiddenException('Organization context is required');
    }
    return { id: user.id, orgId: user.org_id, role: user.role };
  }

  // ── Producer API ─────────────────────────────────────────────────

  /**
   * Adds an item to the queue. Other modules call this to hold
   * documentation, AI suggestions or validation results for a person.
   * While an open item exists for the same source, it is returned instead
   * of a duplicate.
   */
  async createReviewItem(
    orgId: string,
    input: CreateReviewItemInput,
    submittedById: string | null = null,
  ): Promise<HumanReviewItem> {
    const title = input.title?.trim();
    const sourceType = input.sourceType?.trim();
    if (!title) throw new BadRequestException('Title is required');
    if (!sourceType) throw new BadRequestException('Source type is required');

    if (input.sourceId) {
      const existing = await this.reviewRepo.findOne({
        where: {
          orgId,
          itemType: input.itemType,
          sourceType,
          sourceId: input.sourceId,
          status: In([...OPEN_REVIEW_STATUSES]),
        },
      });
      if (existing) return existing;
    }

    if (input.assignedToId) {
      await this.assertAssignableReviewer(orgId, input.assignedToId);
    }

    const now = new Date();
    const history: HumanReviewHistoryEntry[] = [
      {
        action: HumanReviewAction.CREATED,
        fromStatus: null,
        toStatus: HumanReviewStatus.PENDING,
        actorId: submittedById,
        at: now.toISOString(),
      },
    ];
    if (input.assignedToId) {
      history.push({
        action: HumanReviewAction.ASSIGNED,
        fromStatus: HumanReviewStatus.PENDING,
        toStatus: HumanReviewStatus.PENDING,
        actorId: submittedById,
        assigneeId: input.assignedToId,
        at: now.toISOString(),
      });
    }

    const item = this.reviewRepo.create({
      orgId,
      itemType: input.itemType,
      sourceType,
      sourceId: input.sourceId ?? null,
      title,
      summary: input.summary?.trim() || null,
      payload: input.payload ?? null,
      priority: input.priority ?? HumanReviewPriority.MEDIUM,
      status: HumanReviewStatus.PENDING,
      submittedById,
      assignedToId: input.assignedToId ?? null,
      assignedById: input.assignedToId ? submittedById : null,
      assignedAt: input.assignedToId ? now : null,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      history,
    });
    const saved = await this.reviewRepo.save(item);

    if (saved.assignedToId && saved.assignedToId !== submittedById) {
      await this.notify(
        saved.assignedToId,
        'Item assigned for review',
        `"${saved.title}" was assigned to you for review.`,
      );
    }
    return saved;
  }

  // ── HTTP-facing API ──────────────────────────────────────────────

  async create(actor: ReviewActor, dto: CreateHumanReviewItemDto) {
    const item = await this.createReviewItem(
      actor.orgId,
      { ...dto, dueAt: dto.dueAt ?? null },
      actor.id,
    );
    return successResponse(item, 'Review item created');
  }

  async findAll(actor: ReviewActor, filters: ListHumanReviewItemsDto) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(filters.limit) || DEFAULT_PAGE_SIZE),
    );
    const skip = (page - 1) * limit;

    const qb = this.baseQuery(actor.orgId);

    if (filters.status) {
      qb.andWhere('item.status = :status', { status: filters.status });
    } else if (filters.openOnly) {
      qb.andWhere('item.status IN (:...openStatuses)', {
        openStatuses: [...OPEN_REVIEW_STATUSES],
      });
    }
    if (filters.itemType) {
      qb.andWhere('item.itemType = :itemType', { itemType: filters.itemType });
    }
    if (filters.priority) {
      qb.andWhere('item.priority = :priority', { priority: filters.priority });
    }
    if (filters.sourceType) {
      qb.andWhere('item.sourceType = :sourceType', {
        sourceType: filters.sourceType,
      });
    }
    if (filters.sourceId) {
      qb.andWhere('item.sourceId = :sourceId', { sourceId: filters.sourceId });
    }
    if (filters.mine) {
      qb.andWhere('item.assignedToId = :mineId', { mineId: actor.id });
    } else if (filters.unassigned) {
      qb.andWhere('item.assignedToId IS NULL');
    } else if (filters.assignedToId) {
      qb.andWhere('item.assignedToId = :assignedToId', {
        assignedToId: filters.assignedToId,
      });
    }
    if (filters.startDate) {
      qb.andWhere('item.createdAt >= :startDate', {
        startDate: new Date(filters.startDate),
      });
    }
    if (filters.endDate) {
      qb.andWhere('item.createdAt <= :endDate', {
        endDate: new Date(filters.endDate),
      });
    }
    const search = filters.search?.trim();
    if (search) {
      qb.andWhere('(item.title ILIKE :search OR item.summary ILIKE :search)', {
        search: `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      });
    }

    const orderColumn =
      SORT_COLUMNS[filters.sortColumn ?? 'createdAt'] ?? 'item.createdAt';
    const order = filters.sortOrder?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    qb.orderBy(orderColumn, order);
    if (orderColumn !== 'item.createdAt') {
      qb.addOrderBy('item.createdAt', 'DESC');
    }

    const [rows, total] = await qb.skip(skip).take(limit).getManyAndCount();
    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Review items fetched successfully',
    );
  }

  async getStats(actor: ReviewActor) {
    const raw = await this.reviewRepo
      .createQueryBuilder('item')
      .select('item.status', 'status')
      .addSelect('COUNT(item.id)', 'count')
      .where('item.orgId = :orgId', { orgId: actor.orgId })
      .groupBy('item.status')
      .getRawMany<{ status: HumanReviewStatus; count: string }>();

    const byStatus = Object.fromEntries(
      Object.values(HumanReviewStatus).map((status) => [status, 0]),
    ) as Record<HumanReviewStatus, number>;
    for (const row of raw) {
      if (row.status in byStatus) byStatus[row.status] = Number(row.count);
    }
    const open = OPEN_REVIEW_STATUSES.reduce(
      (sum, status) => sum + byStatus[status],
      0,
    );
    const assignedToMe = await this.reviewRepo.count({
      where: {
        orgId: actor.orgId,
        assignedToId: actor.id,
        status: In([...OPEN_REVIEW_STATUSES]),
      },
    });
    return successResponse(
      { byStatus, open, assignedToMe },
      'Review queue stats fetched',
    );
  }

  async findOne(actor: ReviewActor, id: string) {
    const item = await this.baseQuery(actor.orgId)
      .leftJoin('item.decidedBy', 'decidedBy')
      .addSelect([
        'decidedBy.id',
        'decidedBy.firstName',
        'decidedBy.lastName',
        'decidedBy.email',
      ])
      .andWhere('item.id = :id', { id })
      .getOne();
    if (!item) throw new NotFoundException('Review item not found');
    return successResponse(item, 'Review item fetched');
  }

  async assign(actor: ReviewActor, id: string, dto: AssignHumanReviewItemDto) {
    const item = await this.getOwnedItem(actor.orgId, id);
    const assigneeId = dto.assigneeId ?? null;
    if (assigneeId) {
      await this.assertAssignableReviewer(actor.orgId, assigneeId);
    }
    const updated = await this.applyTransition(
      item,
      HumanReviewAction.ASSIGNED,
      actor,
      dto.note,
      { assigneeId },
    );
    if (assigneeId && assigneeId !== actor.id) {
      await this.notify(
        assigneeId,
        'Item assigned for review',
        `"${updated.title}" was assigned to you for review.`,
      );
    }
    return successResponse(updated, 'Review item assigned');
  }

  async start(actor: ReviewActor, id: string) {
    const item = await this.getOwnedItem(actor.orgId, id);
    const updated = await this.applyTransition(
      item,
      HumanReviewAction.STARTED,
      actor,
    );
    return successResponse(updated, 'Review started');
  }

  escalate(actor: ReviewActor, id: string, note?: string) {
    return this.decide(actor, id, HumanReviewAction.ESCALATED, note);
  }

  approve(actor: ReviewActor, id: string, note?: string) {
    return this.decide(actor, id, HumanReviewAction.APPROVED, note);
  }

  reject(actor: ReviewActor, id: string, note?: string) {
    return this.decide(actor, id, HumanReviewAction.REJECTED, note);
  }

  cancel(actor: ReviewActor, id: string, note?: string) {
    return this.decide(actor, id, HumanReviewAction.CANCELLED, note);
  }

  /** Approve or reject many items; failures are reported per item. */
  async bulkDecide(
    actor: ReviewActor,
    ids: string[],
    action: HumanReviewAction.APPROVED | HumanReviewAction.REJECTED,
    note?: string,
  ) {
    const uniqueIds = [...new Set(ids)];
    const succeeded: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];
    for (const id of uniqueIds) {
      try {
        await this.decide(actor, id, action, note);
        succeeded.push(id);
      } catch (error) {
        failed.push({
          id,
          reason: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
    return successResponse(
      { succeeded, failed },
      `Bulk ${ACTION_LABELS[action]} finished`,
    );
  }

  // ── Internals ────────────────────────────────────────────────────

  private baseQuery(orgId: string) {
    return this.reviewRepo
      .createQueryBuilder('item')
      .leftJoin('item.assignedTo', 'assignedTo')
      .addSelect([
        'assignedTo.id',
        'assignedTo.firstName',
        'assignedTo.lastName',
        'assignedTo.email',
      ])
      .leftJoin('item.submittedBy', 'submittedBy')
      .addSelect([
        'submittedBy.id',
        'submittedBy.firstName',
        'submittedBy.lastName',
        'submittedBy.email',
      ])
      .where('item.orgId = :orgId', { orgId });
  }

  private async decide(
    actor: ReviewActor,
    id: string,
    action:
      | HumanReviewAction.ESCALATED
      | HumanReviewAction.APPROVED
      | HumanReviewAction.REJECTED
      | HumanReviewAction.CANCELLED,
    note?: string,
  ) {
    const item = await this.getOwnedItem(actor.orgId, id);
    const updated = await this.applyTransition(item, action, actor, note);

    if (updated.submittedById && updated.submittedById !== actor.id) {
      const label = ACTION_LABELS[action];
      const trimmedNote = note?.trim();
      const reason = trimmedNote ? ` Note: ${trimmedNote}` : '';
      await this.notify(
        updated.submittedById,
        `Review ${label}`,
        `"${updated.title}" was ${label}.${reason}`,
      );
    }
    return successResponse(updated, `Review item ${ACTION_LABELS[action]}`);
  }

  private async getOwnedItem(orgId: string, id: string) {
    const item = await this.reviewRepo.findOne({ where: { id, orgId } });
    if (!item) throw new NotFoundException('Review item not found');
    return item;
  }

  /**
   * Validates and applies a status transition, stamps decision/assignment
   * metadata and appends to the audit trail.
   */
  async applyTransition(
    item: HumanReviewItem,
    action: ReviewTransitionAction,
    actor: ReviewActor,
    note?: string | null,
    options: { assigneeId?: string | null } = {},
  ): Promise<HumanReviewItem> {
    const from = item.status;
    if (!canTransition(from, action)) {
      throw new BadRequestException(
        `Cannot ${ACTION_VERBS[action]} a review item that is ${from}`,
      );
    }
    const trimmedNote = note?.trim() || null;
    if (NOTE_REQUIRED_ACTIONS.includes(action) && !trimmedNote) {
      throw new BadRequestException('A note is required for this action');
    }

    const now = new Date();
    const to = nextStatus(from, action);
    const changes: Partial<HumanReviewItem> = { status: to };

    if (action === HumanReviewAction.ASSIGNED) {
      changes.assignedToId = options.assigneeId ?? null;
      changes.assignedById = actor.id;
      changes.assignedAt = now;
    } else if (action === HumanReviewAction.STARTED && !item.assignedToId) {
      // Starting an unassigned item claims it.
      changes.assignedToId = actor.id;
      changes.assignedById = actor.id;
      changes.assignedAt = now;
    }

    if (DECISION_ACTIONS.includes(action)) {
      changes.decidedById = actor.id;
      changes.decidedAt = now;
      changes.decisionNote = trimmedNote;
    }

    changes.history = [
      ...(item.history ?? []),
      {
        action,
        fromStatus: from,
        toStatus: to,
        actorId: actor.id,
        ...(action === HumanReviewAction.ASSIGNED
          ? { assigneeId: changes.assignedToId ?? null }
          : {}),
        note: trimmedNote,
        at: now.toISOString(),
      },
    ];

    // Guard on the status we read, so two reviewers cannot both decide.
    const result = await this.reviewRepo.update(
      { id: item.id, orgId: item.orgId, status: from },
      changes as QueryDeepPartialEntity<HumanReviewItem>,
    );
    if (!result.affected) {
      throw new ConflictException(
        'This review item was changed by someone else; reload and try again',
      );
    }
    return Object.assign(item, changes);
  }

  private async assertAssignableReviewer(orgId: string, userId: string) {
    const membership = await this.orgUserRepo.findOne({
      where: { userId, orgId },
    });
    if (!membership) {
      throw new BadRequestException(
        'Assignee must be a member of this organization',
      );
    }
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: { role: true },
    });
    if (!user) throw new BadRequestException('Assignee not found');
    const slug = (user.role?.slug ?? '').toUpperCase();
    if (!slug || NON_REVIEWER_ROLE_SLUGS.includes(slug)) {
      throw new BadRequestException('Assignee does not have a reviewer role');
    }
  }

  private async notify(userId: string, title: string, message: string) {
    try {
      await this.notificationService.saveAndEmitNotification(userId, {
        event: NotificatinEvent.HUMAN_REVIEW_UPDATE,
        title,
        message,
      });
    } catch (error) {
      // A failed notification must not undo the review decision.
      this.logger.warn(
        `Failed to send review notification to ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
