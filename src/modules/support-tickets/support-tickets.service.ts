import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  isFamilyPortalRole,
  Roles,
  RbacModule,
  RoleCategory,
  UserStatus,
} from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { combineName, successResponse } from '@common/utils';
import {
  HelpChatMessage,
  HelpChatMessageRole,
} from '@modules/help-chat/entities/help-chat-message.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { Group, GroupStatus } from '@modules/group/entities/group.entity';
import {
  DataSource,
  In,
  Repository,
  SelectQueryBuilder,
  Brackets,
} from 'typeorm';
import {
  SUPPORT_TICKET_CATEGORY_TO_TEAM,
  SUPPORT_TICKET_CONCLUDING_STATUSES,
  SUPPORT_TICKET_MESSAGES,
  SUPPORT_TICKET_NUMBER_PREFIX,
  SUPPORT_TICKET_OPEN_STATUSES,
  TECHNICAL_SUPPORT_GROUP_NAME,
  SupportTicketCategory,
  SupportTicketEventType,
  SupportTicketPriority,
  SupportTicketSource,
  SupportTicketStatus,
} from './constants/support-ticket.constants';
import {
  ACCOUNT_DELETION_MESSAGES,
  ACCOUNT_DELETION_RESPONSE_TARGET_DAYS,
} from './constants/account-deletion.constants';
import { CreateAccountDeletionRequestDto } from './dto/create-account-deletion-request.dto';
import { AssignSupportTicketDto } from './dto/assign-support-ticket.dto';
import { AddSupportTicketAttachmentsDto } from './dto/add-support-ticket-attachments.dto';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { CreateSupportTicketInternalNoteDto } from './dto/create-support-ticket-internal-note.dto';
import { CreateSupportTicketMessageDto } from './dto/create-support-ticket-message.dto';
import { ListSupportTicketsDto } from './dto/list-support-tickets.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketAttachment } from './entities/support-ticket-attachment.entity';
import { SupportTicketEvent } from './entities/support-ticket-event.entity';
import { SupportTicketInternalNote } from './entities/support-ticket-internal-note.entity';
import { SupportTicketMessage } from './entities/support-ticket-message.entity';
import { SupportTicketNumberCounter } from './entities/support-ticket-number-counter.entity';
import {
  toSupportTicketDetailDto,
  toSupportTicketInternalNoteDto,
  toSupportTicketListItemDto,
  toSupportTicketMessageDto,
  toSupportTicketAttachmentDto,
} from './mappers/support-ticket.mapper';
import {
  SupportTicketNotificationService,
  type SupportTicketNotificationContext,
} from './support-ticket-notification.service';
import { SupportTicketGitHubService } from './support-ticket-github.service';
import { isHelpChatEscalationSummaryBody } from './utils/help-chat-escalation-summary.util';
import { isSupportTicketExcludedFromGitHub } from './utils/support-ticket-github-exclusion.util';
import { isEligibleSupportTicketAssigneeRole } from './utils/support-ticket-assignee.util';

type ListScope = 'all' | 'own' | 'assigned';

const SORT_COLUMN_MAP: Record<string, string> = {
  createdAt: 'ticket.createdAt',
  updatedAt: 'ticket.updatedAt',
  priority: 'ticket.priority',
  status: 'ticket.status',
  ticketNumber: 'ticket.ticketNumber',
};

@Injectable()
export class SupportTicketsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(SupportTicket)
    private readonly ticketRepository: Repository<SupportTicket>,
    @InjectRepository(SupportTicketMessage)
    private readonly messageRepository: Repository<SupportTicketMessage>,
    @InjectRepository(SupportTicketInternalNote)
    private readonly internalNoteRepository: Repository<SupportTicketInternalNote>,
    @InjectRepository(SupportTicketEvent)
    private readonly eventRepository: Repository<SupportTicketEvent>,
    @InjectRepository(SupportTicketAttachment)
    private readonly attachmentRepository: Repository<SupportTicketAttachment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
    @InjectRepository(HelpChatMessage)
    private readonly helpChatMessageRepository: Repository<HelpChatMessage>,
    @InjectRepository(Group)
    private readonly groupRepository: Repository<Group>,
    private readonly filesService: FilesService,
    private readonly supportTicketNotificationService: SupportTicketNotificationService,
    private readonly supportTicketGitHubService: SupportTicketGitHubService,
  ) {}

  private toNotificationContext(
    ticket: Pick<
      SupportTicket,
      | 'id'
      | 'orgId'
      | 'ticketNumber'
      | 'subject'
      | 'requesterUserId'
      | 'assignedToUserId'
      | 'source'
    >,
  ): SupportTicketNotificationContext {
    return {
      id: ticket.id,
      orgId: ticket.orgId,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      requesterUserId: ticket.requesterUserId,
      assignedToUserId: ticket.assignedToUserId,
      source: ticket.source,
    };
  }

  private assertUserContext(user: AuthTokenPayload): {
    userId: string;
    orgId: string;
    role: Roles | null;
    roleId?: string;
  } {
    if (!user.id || !user.org_id) {
      throw new ForbiddenException(
        'Unauthorized technical support ticket access.',
      );
    }

    const normalizedRole = (user.role ?? '').toUpperCase();
    const role = Object.values(Roles).includes(normalizedRole as Roles)
      ? (normalizedRole as Roles)
      : null;

    return {
      userId: user.id,
      orgId: user.org_id,
      role,
      roleId: user.role_id,
    };
  }

  private resolveListScope(user: AuthTokenPayload): ListScope {
    const { role } = this.assertUserContext(user);

    // Only the built-in Admin and SuperAdmin roles get the full queue.
    if (role === Roles.SUPERADMIN || role === Roles.ADMIN) {
      return 'all';
    }

    // DSPs, Care Coordinators, and Family users raise tickets; they only ever see their own.
    if (
      role === Roles.DSP ||
      role === Roles.CARE_COORDINATOR ||
      isFamilyPortalRole(role)
    ) {
      return 'own';
    }

    // Every other (custom) role is support staff: their list is limited to the
    // tickets assigned to them. Assignment stays Admin/SuperAdmin-only.
    return 'assigned';
  }

  /** Internal notes stay staff-only — view access alone must not expose them. */
  private async canViewInternalDiscussion(
    user: AuthTokenPayload,
  ): Promise<boolean> {
    const { role, roleId } = this.assertUserContext(user);

    if (role === Roles.SUPERADMIN || role === Roles.ADMIN) {
      return true;
    }

    if (role === Roles.DSP || role === Roles.CARE_COORDINATOR) {
      return false;
    }

    if (roleId) {
      const permission = await this.permissionRepository.findOne({
        where: { roleId, module: RbacModule.SUPPORT_TICKETS },
      });
      return !!(permission?.canEdit || permission?.canDelete);
    }

    return false;
  }

  private async canManageAttachments(user: AuthTokenPayload): Promise<boolean> {
    const { role, roleId } = this.assertUserContext(user);

    if (role === Roles.SUPERADMIN || role === Roles.ADMIN) {
      return true;
    }

    if (roleId) {
      const permission = await this.permissionRepository.findOne({
        where: { roleId, module: RbacModule.SUPPORT_TICKETS },
      });
      return !!(permission?.canEdit || permission?.canDelete);
    }

    return false;
  }

  private applyVisibilityFilter(
    qb: SelectQueryBuilder<SupportTicket>,
    user: AuthTokenPayload,
    scope: ListScope,
  ): void {
    qb.andWhere('ticket.orgId = :orgId', {
      orgId: this.assertUserContext(user).orgId,
    });
    qb.andWhere('ticket.deletedAt IS NULL');

    if (scope === 'own') {
      const { userId } = this.assertUserContext(user);
      qb.andWhere(
        '(ticket.requesterUserId = :userId OR ticket.createdByUserId = :userId)',
        { userId },
      );
    }

    if (scope === 'assigned') {
      const { userId } = this.assertUserContext(user);
      qb.andWhere('ticket.assignedToUserId = :userId', { userId });
    }
  }

  private async assertTicketAccess(
    ticketId: string,
    user: AuthTokenPayload,
  ): Promise<SupportTicket> {
    const scope = this.resolveListScope(user);
    const { orgId } = this.assertUserContext(user);

    const ticket = await this.ticketRepository.findOne({
      where: { id: ticketId, orgId },
    });

    if (!ticket || ticket.deletedAt) {
      throw new NotFoundException('Technical support ticket not found.');
    }

    if (scope === 'own') {
      const { userId } = this.assertUserContext(user);
      const isOwner =
        ticket.requesterUserId === userId || ticket.createdByUserId === userId;
      if (!isOwner) {
        throw new ForbiddenException('You do not have access to this ticket.');
      }
    }

    if (scope === 'assigned') {
      const { userId } = this.assertUserContext(user);
      if (ticket.assignedToUserId !== userId) {
        throw new ForbiddenException('You do not have access to this ticket.');
      }
    }

    return ticket;
  }

  private async allocateTicketNumber(
    orgId: string,
    manager: Repository<SupportTicketNumberCounter>['manager'],
  ): Promise<string> {
    let counter = await manager.findOne(SupportTicketNumberCounter, {
      where: { orgId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!counter) {
      counter = manager.create(SupportTicketNumberCounter, {
        orgId,
        lastNumber: 0,
      });
      await manager.save(counter);
    }

    counter.lastNumber += 1;
    await manager.save(counter);

    return `${SUPPORT_TICKET_NUMBER_PREFIX}-${counter.lastNumber}`;
  }

  private async recordEvent(
    params: {
      orgId: string;
      ticketId: string;
      eventType: SupportTicketEventType;
      actorUserId?: string | null;
      message: string;
      metadata?: Record<string, unknown> | null;
    },
    manager: Repository<SupportTicketEvent>['manager'] = this.eventRepository
      .manager,
  ): Promise<void> {
    const event = manager.create(SupportTicketEvent, {
      orgId: params.orgId,
      ticketId: params.ticketId,
      eventType: params.eventType,
      actorUserId: params.actorUserId ?? null,
      message: params.message,
      metadata: params.metadata ?? null,
    });
    await manager.save(event);
  }

  private applyLifecycleTimestamps(
    ticket: SupportTicket,
    nextStatus: SupportTicketStatus,
  ): void {
    const now = new Date();

    if (nextStatus === SupportTicketStatus.RESOLVED) {
      ticket.resolvedAt = now;
    }

    if (nextStatus === SupportTicketStatus.CLOSED) {
      ticket.closedAt = now;
    }

    if (nextStatus === SupportTicketStatus.REOPENED) {
      ticket.reopenedAt = now;
      ticket.resolvedAt = null;
      ticket.closedAt = null;
    }

    if (
      nextStatus === SupportTicketStatus.OPEN ||
      nextStatus === SupportTicketStatus.IN_PROGRESS ||
      nextStatus === SupportTicketStatus.WAITING_ON_USER
    ) {
      if (ticket.status === SupportTicketStatus.CLOSED) {
        ticket.closedAt = null;
      }
    }
  }

  async create(user: AuthTokenPayload, dto: CreateSupportTicketDto) {
    const { userId, orgId } = this.assertUserContext(user);
    const requesterUserId = dto.requesterUserId ?? userId;

    const requester = await this.userRepository.findOne({
      where: { id: requesterUserId },
    });
    if (!requester) {
      throw new NotFoundException('Requester user not found.');
    }

    const routedTeam = SUPPORT_TICKET_CATEGORY_TO_TEAM[dto.issueCategory];
    const requesterName = combineName({
      names: [requester.firstName, requester.lastName],
    });

    const savedTicket = await this.dataSource.transaction(async (manager) => {
      const ticketNumber = await this.allocateTicketNumber(orgId, manager);

      const ticket = manager.create(SupportTicket, {
        orgId,
        ticketNumber,
        source: SupportTicketSource.MANUAL,
        status: SupportTicketStatus.OPEN,
        priority: dto.priority ?? SupportTicketPriority.MEDIUM,
        issueCategory: dto.issueCategory,
        routedTeam,
        subject: dto.subject.trim(),
        description: dto.description.trim(),
        requesterUserId,
        createdByUserId: userId,
        dspUserId: dto.dspUserId ?? null,
        patientId: dto.patientId ?? null,
        visitId: dto.visitId ?? null,
        userName: requesterName,
        userEmail: requester.email ?? null,
        createdBy: userId,
        updatedBy: userId,
      });

      const saved = await manager.save(ticket);

      const initialMessage = manager.create(SupportTicketMessage, {
        ticketId: saved.id,
        authorUserId: userId,
        body: dto.description.trim(),
        isInternal: false,
        createdBy: userId,
        updatedBy: userId,
      });
      await manager.save(initialMessage);

      await this.recordEvent(
        {
          orgId,
          ticketId: saved.id,
          eventType: SupportTicketEventType.CREATED,
          actorUserId: userId,
          message: `Ticket ${ticketNumber} created.`,
        },
        manager,
      );

      await this.recordEvent(
        {
          orgId,
          ticketId: saved.id,
          eventType: SupportTicketEventType.ROUTED,
          actorUserId: userId,
          message: `Ticket routed to ${routedTeam} team.`,
          metadata: { routedTeam, issueCategory: dto.issueCategory },
        },
        manager,
      );

      return saved;
    });

    this.supportTicketNotificationService.notifyTicketCreated(
      this.toNotificationContext(savedTicket),
      userId,
    );

    const detail = await this.findOneDetail(savedTicket.id, user);
    return successResponse(detail.data, 'Technical support ticket created');
  }

  private findPendingAccountDeletionTicket(
    userId: string,
    orgId: string,
    manager: Repository<SupportTicket>['manager'] = this.ticketRepository
      .manager,
  ): Promise<SupportTicket | null> {
    return manager.findOne(SupportTicket, {
      where: {
        orgId,
        requesterUserId: userId,
        source: SupportTicketSource.ACCOUNT_DELETION,
        status: In(SUPPORT_TICKET_OPEN_STATUSES),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private toAccountDeletionState(ticket: SupportTicket | null) {
    return {
      pending: Boolean(ticket),
      requestedAt: ticket?.createdAt ?? null,
      ticketId: ticket?.id ?? null,
      ticketNumber: ticket?.ticketNumber ?? null,
      status: ticket?.status ?? null,
    };
  }

  /** Profile Settings uses this to show "Deletion requested on [date]". */
  async getAccountDeletionRequest(user: AuthTokenPayload) {
    const { userId, orgId } = this.assertUserContext(user);
    const ticket = await this.findPendingAccountDeletionTicket(userId, orgId);
    return successResponse(
      this.toAccountDeletionState(ticket),
      ACCOUNT_DELETION_MESSAGES.STATUS,
    );
  }

  /**
   * Any signed-in user can ask their organization to delete their account.
   * Creates one ACCOUNT_DELETION support ticket for the org's admins to
   * review; a second request while one is pending is rejected with 409.
   */
  async requestAccountDeletion(
    user: AuthTokenPayload,
    dto: CreateAccountDeletionRequestDto,
  ) {
    const { userId, orgId } = this.assertUserContext(user);
    const reason = dto.reason?.trim() || null;

    const requester = await this.userRepository.findOne({
      where: { id: userId },
      relations: { role: true },
    });
    if (!requester) {
      throw new NotFoundException('Requester user not found.');
    }

    const requesterRole = (requester.role?.slug ?? user.role ?? '')
      .toString()
      .toUpperCase();
    // An org's own administrators cannot approve their own deletion, so their
    // requests are escalated to the platform SuperAdmins.
    const escalateToSuperAdmin =
      requesterRole === Roles.ADMIN || requesterRole === Roles.SUPERADMIN;
    const requesterName =
      combineName({ names: [requester.firstName, requester.lastName] }) ||
      requester.email ||
      'Unknown user';
    const issueCategory = SupportTicketCategory.GENERAL_SUPPORT;
    const routedTeam = SUPPORT_TICKET_CATEGORY_TO_TEAM[issueCategory];

    const savedTicket = await this.dataSource.transaction(async (manager) => {
      // Serialize concurrent requests from the same user so only one ticket
      // can ever be pending.
      await manager.findOne(User, {
        where: { id: userId },
        select: { id: true },
        lock: { mode: 'pessimistic_write' },
      });

      const existing = await this.findPendingAccountDeletionTicket(
        userId,
        orgId,
        manager,
      );
      if (existing) {
        throw new ConflictException(ACCOUNT_DELETION_MESSAGES.ALREADY_REQUESTED);
      }

      const requestedAt = new Date();
      const description = ACCOUNT_DELETION_MESSAGES.DESCRIPTION({
        requesterName,
        requesterEmail: requester.email ?? null,
        requesterRole: requester.role?.name ?? (requesterRole || null),
        requestedAt,
        reason,
      });
      const ticketNumber = await this.allocateTicketNumber(orgId, manager);

      const ticket = manager.create(SupportTicket, {
        orgId,
        ticketNumber,
        source: SupportTicketSource.ACCOUNT_DELETION,
        status: SupportTicketStatus.OPEN,
        priority: escalateToSuperAdmin
          ? SupportTicketPriority.HIGH
          : SupportTicketPriority.MEDIUM,
        issueCategory,
        routedTeam,
        subject: ACCOUNT_DELETION_MESSAGES.SUBJECT(requesterName),
        description,
        requesterUserId: userId,
        createdByUserId: userId,
        userName: requesterName,
        userEmail: requester.email ?? null,
        escalationReason: escalateToSuperAdmin
          ? 'Requester is an organization administrator; routed to SuperAdmin.'
          : null,
        metadata: {
          type: 'account_deletion',
          requestedAt: requestedAt.toISOString(),
          reason,
          requesterRole: requesterRole || null,
          escalatedToSuperAdmin: escalateToSuperAdmin,
          responseTargetDays: ACCOUNT_DELETION_RESPONSE_TARGET_DAYS,
        },
        createdBy: userId,
        updatedBy: userId,
      });
      const saved = await manager.save(ticket);

      await manager.save(
        manager.create(SupportTicketMessage, {
          ticketId: saved.id,
          authorUserId: userId,
          body: description,
          isInternal: false,
          createdBy: userId,
          updatedBy: userId,
        }),
      );

      await this.recordEvent(
        {
          orgId,
          ticketId: saved.id,
          eventType: SupportTicketEventType.CREATED,
          actorUserId: userId,
          message: `Account deletion request ${ticketNumber} created.`,
          metadata: { source: SupportTicketSource.ACCOUNT_DELETION },
        },
        manager,
      );

      await this.recordEvent(
        {
          orgId,
          ticketId: saved.id,
          eventType: SupportTicketEventType.ROUTED,
          actorUserId: userId,
          message: escalateToSuperAdmin
            ? 'Account deletion request escalated to SuperAdmin.'
            : `Ticket routed to ${routedTeam} team.`,
          metadata: {
            routedTeam,
            issueCategory,
            escalatedToSuperAdmin: escalateToSuperAdmin,
          },
        },
        manager,
      );

      return saved;
    });

    this.supportTicketNotificationService.notifyAccountDeletionRequested(
      this.toNotificationContext(savedTicket),
      userId,
      { escalateToSuperAdmin },
    );

    return successResponse(
      this.toAccountDeletionState(savedTicket),
      ACCOUNT_DELETION_MESSAGES.CREATED,
    );
  }

  async notifyHelpChatTicketCreated(
    ticketId: string,
    user: AuthTokenPayload,
  ): Promise<boolean> {
    const { userId, orgId } = this.assertUserContext(user);
    const ticket = await this.ticketRepository.findOne({
      where: {
        id: ticketId,
        orgId,
        source: SupportTicketSource.HELP_CHAT_ESCALATION,
        requesterUserId: userId,
      },
    });

    if (!ticket || ticket.deletedAt) {
      return false;
    }

    this.supportTicketNotificationService.notifyTicketCreated(
      this.toNotificationContext(ticket),
      userId,
    );
    return true;
  }

  /**
   * MED-BUG-39: the newest still-open Help Chat ticket for a session, owned by
   * this requester. A timed-out escalation can create the ticket on the agent
   * side without the session learning about it; retrying must reuse that
   * ticket instead of opening a second one.
   */
  async findOpenHelpChatTicketForSession(
    sessionId: string,
    user: AuthTokenPayload,
  ): Promise<{ id: string; ticketNumber: string } | null> {
    const { userId, orgId } = this.assertUserContext(user);
    const ticket = await this.ticketRepository.findOne({
      where: {
        helpChatSessionId: sessionId,
        orgId,
        requesterUserId: userId,
        source: SupportTicketSource.HELP_CHAT_ESCALATION,
        status: In(SUPPORT_TICKET_OPEN_STATUSES),
      },
      order: { createdAt: 'DESC' },
    });

    if (!ticket || ticket.deletedAt) {
      return null;
    }
    return { id: ticket.id, ticketNumber: ticket.ticketNumber };
  }

  async getHelpChatTranscript(id: string, user: AuthTokenPayload) {
    const ticket = await this.assertTicketAccess(id, user);

    if (!ticket.helpChatSessionId) {
      throw new NotFoundException(
        'No Help Chat session is linked to this technical support ticket.',
      );
    }

    const messages = await this.helpChatMessageRepository.find({
      where: { sessionId: ticket.helpChatSessionId },
      order: { createdAt: 'ASC' },
    });

    return successResponse(
      {
        sessionId: ticket.helpChatSessionId,
        messages: messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          agentName: message.agentName,
          grounded: message.grounded,
          toolsUsed: message.toolsUsed,
          escalated: message.escalated,
          supportTicket:
            message.supportTicketId && message.supportTicketNumber
              ? {
                  localId: message.supportTicketId,
                  ticketNumber: message.supportTicketNumber,
                }
              : null,
          createdAt: message.createdAt,
        })),
      },
      'Technical support ticket Help Chat transcript',
    );
  }

  async findAll(user: AuthTokenPayload, dto: ListSupportTicketsDto) {
    const scope = this.resolveListScope(user);
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;
    const sortColumn =
      SORT_COLUMN_MAP[dto.sortBy ?? 'createdAt'] ?? SORT_COLUMN_MAP.createdAt;
    const sortOrder = dto.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.requesterUser', 'requesterUser')
      .leftJoinAndSelect('ticket.assignedToUser', 'assignedToUser')
      .leftJoinAndSelect('ticket.assignedToGroup', 'assignedToGroup')
      .leftJoinAndSelect('ticket.dspUser', 'dspUser')
      .leftJoinAndSelect('ticket.patient', 'patient');

    this.applyVisibilityFilter(qb, user, scope);

    if (dto.status) {
      qb.andWhere('ticket.status = :status', { status: dto.status });
    }
    if (dto.priority) {
      qb.andWhere('ticket.priority = :priority', { priority: dto.priority });
    }
    if (dto.issueCategory) {
      qb.andWhere('ticket.issueCategory = :issueCategory', {
        issueCategory: dto.issueCategory,
      });
    }
    if (dto.routedTeam) {
      qb.andWhere('ticket.routedTeam = :routedTeam', {
        routedTeam: dto.routedTeam,
      });
    }
    if (dto.source) {
      qb.andWhere('ticket.source = :source', { source: dto.source });
    }
    if (dto.assignedToUserId === 'unassigned') {
      qb.andWhere('ticket.assignedToUserId IS NULL');
    } else if (dto.assignedToUserId) {
      qb.andWhere('ticket.assignedToUserId = :assignedToUserId', {
        assignedToUserId: dto.assignedToUserId,
      });
    }
    if (dto.requesterUserId) {
      qb.andWhere('ticket.requesterUserId = :requesterUserId', {
        requesterUserId: dto.requesterUserId,
      });
    }
    if (dto.search?.trim()) {
      // Each whitespace-separated term must match (AND). Terms can hit ticket
      // fields, requester, or assignee — including partial name tokens
      // (e.g. "nik hil" matches firstName "Nikhil").
      const terms = dto.search.trim().split(/\s+/).filter(Boolean);
      terms.forEach((term, index) => {
        const param = `search${index}`;
        qb.andWhere(
          `(ticket.ticketNumber ILIKE :${param}
            OR ticket.subject ILIKE :${param}
            OR ticket.description ILIKE :${param}
            OR requesterUser.firstName ILIKE :${param}
            OR requesterUser.lastName ILIKE :${param}
            OR requesterUser.email ILIKE :${param}
            OR CONCAT(COALESCE(requesterUser.firstName, ''), ' ', COALESCE(requesterUser.lastName, '')) ILIKE :${param}
            OR assignedToUser.firstName ILIKE :${param}
            OR assignedToUser.lastName ILIKE :${param}
            OR assignedToUser.email ILIKE :${param}
            OR CONCAT(COALESCE(assignedToUser.firstName, ''), ' ', COALESCE(assignedToUser.lastName, '')) ILIKE :${param}
            OR assignedToGroup.name ILIKE :${param})`,
          { [param]: `%${term}%` },
        );
      });
    }

    const [rows, total] = await qb
      .orderBy(sortColumn, sortOrder)
      .skip(skip)
      .take(limit)
      .getManyAndCount();

    return successResponse(
      {
        items: rows.map(toSupportTicketListItemDto),
        total,
        page,
        limit,
      },
      'Technical support tickets',
    );
  }

  async findOneDetail(id: string, user: AuthTokenPayload) {
    await this.assertTicketAccess(id, user);
    const includeInternalNotes = await this.canViewInternalDiscussion(user);

    const ticket = await this.ticketRepository.findOne({
      where: { id },
      relations: {
        requesterUser: true,
        createdByUser: true,
        assignedToUser: true,
        assignedToGroup: true,
        dspUser: true,
        patient: true,
        helpChatSession: true,
        messages: {
          authorUser: true,
          attachments: { file: true, uploadedByUser: true },
        },
        internalNotes: includeInternalNotes
          ? {
              authorUser: true,
              attachments: { file: true, uploadedByUser: true },
            }
          : false,
        attachments: { file: true, uploadedByUser: true },
        events: { actorUser: true },
      },
      order: {
        messages: { createdAt: 'ASC' },
        // Only order by internal notes when the relation is actually joined —
        // otherwise TypeORM emits an ORDER BY for a column it never selected.
        ...(includeInternalNotes
          ? { internalNotes: { createdAt: 'ASC' as const } }
          : {}),
        events: { createdAt: 'ASC' },
      },
    });

    if (!ticket) {
      throw new NotFoundException('Technical support ticket not found.');
    }

    return successResponse(
      toSupportTicketDetailDto(ticket, { includeInternalNotes }),
      'Technical support ticket detail',
    );
  }

  async update(
    id: string,
    user: AuthTokenPayload,
    dto: UpdateSupportTicketDto,
  ) {
    const scope = this.resolveListScope(user);
    // Requesters (own) cannot triage tickets. Admin/SuperAdmin (all) and
    // assigned staff (assigned) can update tickets they can already access.
    if (scope === 'own') {
      throw new ForbiddenException(
        'You do not have permission to update this ticket.',
      );
    }

    const ticket = await this.assertTicketAccess(id, user);
    const { userId, orgId } = this.assertUserContext(user);
    const previousStatus = ticket.status;
    const previousPriority = ticket.priority;
    const previousCategory = ticket.issueCategory;
    const isConcludingStatus = dto.status
      ? SUPPORT_TICKET_CONCLUDING_STATUSES.has(dto.status)
      : false;
    const isStatusChanging = Boolean(
      dto.status && dto.status !== previousStatus,
    );
    const trimmedConclusion = dto.conclusion?.trim() ?? '';

    if (isConcludingStatus && isStatusChanging && !trimmedConclusion) {
      throw new BadRequestException(
        SUPPORT_TICKET_MESSAGES.CONCLUSION_REQUIRED,
      );
    }

    if (dto.status) {
      ticket.status = dto.status;
      this.applyLifecycleTimestamps(ticket, dto.status);
    }
    if (dto.priority) {
      ticket.priority = dto.priority;
    }
    if (dto.issueCategory) {
      ticket.issueCategory = dto.issueCategory;
      ticket.routedTeam = SUPPORT_TICKET_CATEGORY_TO_TEAM[dto.issueCategory];
    }
    if (isConcludingStatus && isStatusChanging) {
      ticket.conclusion = trimmedConclusion;
    }
    if (dto.status === SupportTicketStatus.REOPENED && isStatusChanging) {
      ticket.conclusion = null;
    }

    ticket.updatedBy = userId;
    await this.ticketRepository.save(ticket);

    if (dto.status && dto.status !== previousStatus) {
      const conclusionForEvent =
        isConcludingStatus && trimmedConclusion ? trimmedConclusion : null;

      await this.recordEvent({
        orgId,
        ticketId: ticket.id,
        eventType:
          dto.status === SupportTicketStatus.RESOLVED
            ? SupportTicketEventType.RESOLVED
            : dto.status === SupportTicketStatus.CLOSED
              ? SupportTicketEventType.CLOSED
              : dto.status === SupportTicketStatus.REOPENED
                ? SupportTicketEventType.REOPENED
                : SupportTicketEventType.STATUS_CHANGED,
        actorUserId: userId,
        message: conclusionForEvent
          ? SUPPORT_TICKET_MESSAGES.STATUS_CHANGED_WITH_CONCLUSION(
              previousStatus,
              dto.status,
              conclusionForEvent,
            )
          : SUPPORT_TICKET_MESSAGES.STATUS_CHANGED(previousStatus, dto.status),
        metadata: {
          from: previousStatus,
          to: dto.status,
          ...(conclusionForEvent ? { conclusion: conclusionForEvent } : {}),
        },
      });

      this.supportTicketNotificationService.notifyTicketStatusChanged(
        this.toNotificationContext(ticket),
        userId,
        dto.status,
        ticket.conclusion,
      );
    }

    if (dto.priority && dto.priority !== previousPriority) {
      await this.recordEvent({
        orgId,
        ticketId: ticket.id,
        eventType: SupportTicketEventType.STATUS_CHANGED,
        actorUserId: userId,
        message: `Priority changed from ${previousPriority} to ${dto.priority}.`,
        metadata: { from: previousPriority, to: dto.priority },
      });
    }

    if (dto.issueCategory && dto.issueCategory !== previousCategory) {
      await this.recordEvent({
        orgId,
        ticketId: ticket.id,
        eventType: SupportTicketEventType.ROUTED,
        actorUserId: userId,
        message: `Ticket re-routed to ${ticket.routedTeam} team.`,
        metadata: {
          from: previousCategory,
          to: dto.issueCategory,
          routedTeam: ticket.routedTeam,
        },
      });
    }

    return this.findOneDetail(id, user);
  }

  async getAssignees(user: AuthTokenPayload) {
    const scope = this.resolveListScope(user);
    if (scope !== 'all') {
      throw new ForbiddenException(
        'You do not have permission to view assignees.',
      );
    }

    const { orgId, role } = this.assertUserContext(user);

    const supportEditPermissions = await this.permissionRepository.find({
      where: { module: RbacModule.SUPPORT_TICKETS, canEdit: true },
      select: { roleId: true },
    });
    const supportEditRoleIds = new Set(
      supportEditPermissions.map((permission) => permission.roleId),
    );

    const qb = this.userRepository
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role')
      .leftJoin('user.userOrgs', 'userOrg')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE });

    qb.andWhere(
      new Brackets((where) => {
        where.where('userOrg.orgId = :orgId', { orgId });

        if (role === Roles.SUPERADMIN) {
          where.orWhere('role.slug = :superadminSlug', {
            superadminSlug: Roles.SUPERADMIN,
          });
        }
      }),
    );

    const users = await qb
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .getMany();

    const assignees = users.filter((candidate) => {
      if (isEligibleSupportTicketAssigneeRole(candidate.role)) {
        return true;
      }

      return (
        !!candidate.roleId &&
        supportEditRoleIds.has(candidate.roleId) &&
        candidate.role?.category === RoleCategory.EMPLOYEE
      );
    });

    const technicalSupportGroup = await this.groupRepository
      .createQueryBuilder('g')
      .where('g.org_id = :orgId', { orgId })
      .andWhere('LOWER(g.name) = LOWER(:name)', {
        name: TECHNICAL_SUPPORT_GROUP_NAME,
      })
      .andWhere('g.deleted_at IS NULL')
      .andWhere('g.status = :status', { status: GroupStatus.ACTIVE })
      .getOne();

    const groupAssignees = technicalSupportGroup
      ? [
          {
            kind: 'group' as const,
            id: technicalSupportGroup.id,
            firstName: technicalSupportGroup.name,
            lastName: null,
            email: null,
            role: {
              id: technicalSupportGroup.id,
              name: 'Group',
              slug: 'GROUP',
            },
          },
        ]
      : [];

    return successResponse(
      [
        ...groupAssignees,
        ...assignees.map((assignee) => ({
          kind: 'user' as const,
          id: assignee.id,
          firstName: assignee.firstName,
          lastName: assignee.lastName,
          email: assignee.email,
          role: assignee.role
            ? {
                id: assignee.role.id,
                name: assignee.role.name,
                slug: assignee.role.slug,
              }
            : null,
        })),
      ],
      'Technical support ticket assignees',
    );
  }

  /**
   * Requesters are derived from existing tickets rather than the org user list
   * so the filter always mirrors what the queue can actually show (the user
   * list hides SuperAdmins from other SuperAdmins).
   */
  async getRequesters(user: AuthTokenPayload) {
    const scope = this.resolveListScope(user);

    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .innerJoin('ticket.requesterUser', 'requesterUser')
      .leftJoin('requesterUser.role', 'role')
      .select('requesterUser.id', 'id')
      .addSelect('requesterUser.firstName', 'firstName')
      .addSelect('requesterUser.lastName', 'lastName')
      .addSelect('requesterUser.email', 'email')
      .addSelect('role.id', 'roleId')
      .addSelect('role.name', 'roleName')
      .addSelect('role.slug', 'roleSlug')
      .distinct(true)
      .orderBy('requesterUser.firstName', 'ASC')
      .addOrderBy('requesterUser.lastName', 'ASC');

    this.applyVisibilityFilter(qb, user, scope);

    const rows = await qb.getRawMany<{
      id: string;
      firstName: string | null;
      lastName: string | null;
      email: string | null;
      roleId: string | null;
      roleName: string | null;
      roleSlug: string | null;
    }>();

    return successResponse(
      rows.map((row) => ({
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
        role: row.roleId
          ? { id: row.roleId, name: row.roleName, slug: row.roleSlug }
          : null,
      })),
      'Technical support ticket requesters',
    );
  }

  private assertSystemAdminAssigner(user: AuthTokenPayload): void {
    const { role } = this.assertUserContext(user);
    if (role !== Roles.SUPERADMIN && role !== Roles.ADMIN) {
      throw new ForbiddenException(
        'Only Admin and SuperAdmin can assign tickets.',
      );
    }
  }

  async assign(
    id: string,
    user: AuthTokenPayload,
    dto: AssignSupportTicketDto,
  ) {
    this.assertSystemAdminAssigner(user);

    const scope = this.resolveListScope(user);
    if (scope !== 'all') {
      throw new ForbiddenException(
        'You do not have permission to assign tickets.',
      );
    }

    if (dto.assignedToUserId && dto.assignedToGroupId) {
      throw new BadRequestException('Assign to a user or a group, not both.');
    }

    const ticket = await this.assertTicketAccess(id, user);
    const { userId, orgId } = this.assertUserContext(user);
    const previousAssigneeId = ticket.assignedToUserId;
    const previousGroupId = ticket.assignedToGroupId;

    let nextUserId: string | null = dto.assignedToUserId ?? null;
    let nextGroupId: string | null = dto.assignedToGroupId ?? null;

    // Explicitly clearing one side also clears the other when the FE sends nulls.
    if (
      dto.assignedToUserId === undefined &&
      dto.assignedToGroupId === undefined
    ) {
      nextUserId = null;
      nextGroupId = null;
    } else if (dto.assignedToUserId) {
      nextGroupId = null;
    } else if (dto.assignedToGroupId) {
      nextUserId = null;
    } else {
      nextUserId = null;
      nextGroupId = null;
    }

    if (nextUserId) {
      const assignee = await this.userRepository.findOne({
        where: { id: nextUserId },
        relations: { role: true },
      });
      if (!assignee) {
        throw new NotFoundException('Assignee user not found.');
      }
      if (!isEligibleSupportTicketAssigneeRole(assignee.role)) {
        throw new BadRequestException(
          'Tickets can only be assigned to Admin, SuperAdmin, or Employee roles.',
        );
      }
    }

    let assignedTechnicalSupportGroup = false;
    if (nextGroupId) {
      const group = await this.groupRepository.findOne({
        where: { id: nextGroupId, orgId },
      });
      if (
        !group ||
        group.deletedAt ||
        (group.status as GroupStatus) !== GroupStatus.ACTIVE
      ) {
        throw new NotFoundException('Assignee group not found.');
      }
      if (
        group.name.trim().toLowerCase() !==
        TECHNICAL_SUPPORT_GROUP_NAME.toLowerCase()
      ) {
        throw new BadRequestException(
          'Only the Technical Support group can be used as a ticket assignee.',
        );
      }
      assignedTechnicalSupportGroup = true;
    }

    ticket.assignedToUserId = nextUserId;
    ticket.assignedToGroupId = nextGroupId;
    ticket.updatedBy = userId;
    await this.ticketRepository.save(ticket);

    const eventType =
      (previousAssigneeId || previousGroupId) && (nextUserId || nextGroupId)
        ? SupportTicketEventType.REASSIGNED
        : SupportTicketEventType.ASSIGNED;

    await this.recordEvent({
      orgId,
      ticketId: ticket.id,
      eventType,
      actorUserId: userId,
      message: nextUserId
        ? `Ticket assigned to user ${nextUserId}.`
        : nextGroupId
          ? `Ticket assigned to ${TECHNICAL_SUPPORT_GROUP_NAME} group.`
          : 'Ticket unassigned.',
      metadata: {
        fromUserId: previousAssigneeId,
        fromGroupId: previousGroupId,
        toUserId: nextUserId,
        toGroupId: nextGroupId,
      },
    });

    if (nextUserId) {
      this.supportTicketNotificationService.notifyTicketAssigned(
        this.toNotificationContext(ticket),
        userId,
      );
    }

    // GitHub issue is created at most once per ticket. Unassign / reassign
    // must never clear githubIssueNumber/Url or open a duplicate issue.
    // Tickets carrying personal details (account deletion) never leave UnityDSP.
    if (
      assignedTechnicalSupportGroup &&
      isSupportTicketExcludedFromGitHub(ticket)
    ) {
      await this.recordEvent({
        orgId,
        ticketId: ticket.id,
        eventType: SupportTicketEventType.ASSIGNED,
        actorUserId: userId,
        message:
          'GitHub issue not created: this ticket contains personal details and stays inside UnityDSP.',
        metadata: { githubSkipped: true, source: ticket.source },
      });
    } else if (assignedTechnicalSupportGroup) {
      const existingNumber = ticket.githubIssueNumber;
      const existingUrl = ticket.githubIssueUrl?.trim() || null;

      if (existingNumber || existingUrl) {
        await this.recordEvent({
          orgId,
          ticketId: ticket.id,
          eventType: SupportTicketEventType.ASSIGNED,
          actorUserId: userId,
          message: existingNumber
            ? `Existing GitHub issue #${existingNumber} reused for Technical Support assignment.`
            : 'Existing GitHub issue reused for Technical Support assignment.',
          metadata: {
            githubIssueNumber: existingNumber,
            githubIssueUrl: existingUrl,
            reused: true,
          },
        });
      } else {
        const github =
          await this.supportTicketGitHubService.createIssueForTicket({
            ticketNumber: ticket.ticketNumber,
            subject: ticket.subject,
            description: ticket.description,
            classification: ticket.classification,
            requesterEmail: ticket.userEmail,
            source: ticket.source,
          });
        if (github) {
          ticket.githubIssueNumber = github.number;
          ticket.githubIssueUrl = github.htmlUrl;
          await this.ticketRepository.save(ticket);
          await this.recordEvent({
            orgId,
            ticketId: ticket.id,
            eventType: SupportTicketEventType.REPLY_ADDED,
            actorUserId: userId,
            message: `GitHub issue #${github.number} created for Technical Support assignment.`,
            metadata: {
              githubIssueNumber: github.number,
              githubIssueUrl: github.htmlUrl,
              reused: false,
            },
          });
        }
      }
    }

    return this.findOneDetail(id, user);
  }

  /**
   * Claim an unassigned ticket for the current staff user.
   * Concurrent claims are serialized with a row lock; the second caller gets 409.
   */
  async claim(id: string, user: AuthTokenPayload) {
    this.assertSystemAdminAssigner(user);

    const scope = this.resolveListScope(user);
    if (scope !== 'all') {
      throw new ForbiddenException(
        'You do not have permission to claim tickets.',
      );
    }

    const { userId, orgId } = this.assertUserContext(user);

    await this.dataSource.transaction(async (manager) => {
      // Lock the ticket row only — joining assignedToUser here makes TypeORM
      // emit FOR UPDATE over a LEFT JOIN, which Postgres rejects.
      const ticket = await manager.findOne(SupportTicket, {
        where: { id, orgId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!ticket || ticket.deletedAt) {
        throw new NotFoundException('Technical support ticket not found.');
      }

      if (ticket.assignedToUserId) {
        if (ticket.assignedToUserId === userId) {
          return;
        }

        const claimant = await manager.findOne(User, {
          where: { id: ticket.assignedToUserId },
          select: { firstName: true, lastName: true },
        });
        const claimantName = combineName({
          names: [claimant?.firstName, claimant?.lastName],
        });
        throw new ConflictException(
          claimantName
            ? `Ticket already claimed by ${claimantName}.`
            : 'Ticket already claimed by another agent.',
        );
      }

      const previousStatus = ticket.status;
      ticket.assignedToUserId = userId;
      ticket.assignedToGroupId = null;
      ticket.updatedBy = userId;
      if (
        ticket.status === SupportTicketStatus.OPEN ||
        ticket.status === SupportTicketStatus.REOPENED
      ) {
        ticket.status = SupportTicketStatus.IN_PROGRESS;
      }
      await manager.save(ticket);

      await this.recordEvent(
        {
          orgId,
          ticketId: ticket.id,
          eventType: SupportTicketEventType.ASSIGNED,
          actorUserId: userId,
          message: `Ticket claimed by user ${userId}.`,
          metadata: {
            from: null,
            to: userId,
            claimed: true,
          },
        },
        manager,
      );

      if (previousStatus !== ticket.status) {
        await this.recordEvent(
          {
            orgId,
            ticketId: ticket.id,
            eventType: SupportTicketEventType.STATUS_CHANGED,
            actorUserId: userId,
            message: `Status changed from ${previousStatus} to ${ticket.status}.`,
            metadata: {
              from: previousStatus,
              to: ticket.status,
              claimed: true,
            },
          },
          manager,
        );
      }
    });

    return this.findOneDetail(id, user);
  }

  /**
   * Lightweight ticket conversation for Help Chat live-support mode.
   * Returns public (non-internal) messages only.
   */
  async getRequesterConversation(id: string, user: AuthTokenPayload) {
    await this.assertTicketAccess(id, user);

    const ticket = await this.ticketRepository.findOne({
      where: { id },
      relations: {
        messages: {
          authorUser: true,
          attachments: { file: true, uploadedByUser: true },
        },
      },
      order: {
        messages: { createdAt: 'ASC' },
      },
    });

    if (!ticket || ticket.deletedAt) {
      throw new NotFoundException('Technical support ticket not found.');
    }

    return {
      ticket: {
        localId: ticket.id,
        ticketNumber: ticket.ticketNumber,
      },
      messages: (ticket.messages ?? [])
        .filter(
          (message) =>
            !message.isInternal &&
            !isHelpChatEscalationSummaryBody(message.body, ticket.description),
        )
        .map(toSupportTicketMessageDto),
    };
  }

  async addMessage(
    id: string,
    user: AuthTokenPayload,
    dto: CreateSupportTicketMessageDto,
  ) {
    const message = await this.addRequesterReply(id, user, dto.body);
    return successResponse(message, 'Reply added');
  }

  /** Add a public requester/staff reply and return the message DTO. */
  async addRequesterReply(id: string, user: AuthTokenPayload, body: string) {
    const ticket = await this.assertTicketAccess(id, user);
    const { userId, orgId } = this.assertUserContext(user);

    const message = this.messageRepository.create({
      ticketId: ticket.id,
      authorUserId: userId,
      body: body.trim(),
      isInternal: false,
      createdBy: userId,
      updatedBy: userId,
    });
    const saved = await this.messageRepository.save(message);

    await this.recordEvent({
      orgId,
      ticketId: ticket.id,
      eventType: SupportTicketEventType.REPLY_ADDED,
      actorUserId: userId,
      message: 'A new reply was added to the ticket.',
    });

    this.supportTicketNotificationService.notifyTicketReply(
      this.toNotificationContext(ticket),
      userId,
    );

    // Mirror staff replies into the linked Help Chat session so the drawer
    // can show them without only relying on ticket-detail polling.
    if (
      ticket.helpChatSessionId &&
      ticket.requesterUserId &&
      ticket.requesterUserId !== userId
    ) {
      await this.helpChatMessageRepository.save(
        this.helpChatMessageRepository.create({
          sessionId: ticket.helpChatSessionId,
          role: HelpChatMessageRole.STAFF,
          content: body.trim(),
          authorUserId: userId,
          grounded: true,
        }),
      );
    }

    const withAuthor = await this.messageRepository.findOne({
      where: { id: saved.id },
      relations: { authorUser: true },
    });

    return toSupportTicketMessageDto(withAuthor ?? saved);
  }

  async addInternalNote(
    id: string,
    user: AuthTokenPayload,
    dto: CreateSupportTicketInternalNoteDto,
  ) {
    const canViewInternal = await this.canViewInternalDiscussion(user);
    if (!canViewInternal) {
      throw new ForbiddenException(
        'You do not have permission to add internal notes.',
      );
    }

    const ticket = await this.assertTicketAccess(id, user);
    const { userId, orgId } = this.assertUserContext(user);

    const note = this.internalNoteRepository.create({
      ticketId: ticket.id,
      authorUserId: userId,
      body: dto.body.trim(),
      createdBy: userId,
      updatedBy: userId,
    });
    const saved = await this.internalNoteRepository.save(note);

    await this.recordEvent({
      orgId,
      ticketId: ticket.id,
      eventType: SupportTicketEventType.INTERNAL_NOTE_ADDED,
      actorUserId: userId,
      message: 'An internal note was added to the ticket.',
    });

    this.supportTicketNotificationService.notifyInternalNoteAdded(
      this.toNotificationContext(ticket),
      userId,
    );

    const withAuthor = await this.internalNoteRepository.findOne({
      where: { id: saved.id },
      relations: { authorUser: true },
    });

    return successResponse(
      toSupportTicketInternalNoteDto(withAuthor ?? saved),
      'Internal note added',
    );
  }

  async addAttachments(
    id: string,
    user: AuthTokenPayload,
    files: Express.Multer.File[],
    dto: AddSupportTicketAttachmentsDto = {},
  ) {
    if (!files?.length) {
      throw new BadRequestException('At least one file is required.');
    }

    if (dto.messageId && dto.internalNoteId) {
      throw new BadRequestException(
        'Attach to a message or an internal note, not both.',
      );
    }

    const ticket = await this.assertTicketAccess(id, user);
    const { userId, orgId } = this.assertUserContext(user);

    let messageId: string | null = null;
    let internalNoteId: string | null = null;

    if (dto.messageId) {
      const message = await this.messageRepository.findOne({
        where: { id: dto.messageId, ticketId: ticket.id },
      });
      if (!message) {
        throw new NotFoundException('Ticket message not found.');
      }
      messageId = message.id;
    }

    if (dto.internalNoteId) {
      const canViewInternal = await this.canViewInternalDiscussion(user);
      if (!canViewInternal) {
        throw new ForbiddenException(
          'You do not have permission to attach files to internal notes.',
        );
      }
      const note = await this.internalNoteRepository.findOne({
        where: { id: dto.internalNoteId, ticketId: ticket.id },
      });
      if (!note) {
        throw new NotFoundException('Internal note not found.');
      }
      internalNoteId = note.id;
    }

    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: userId,
      relatedEntityType: FileRelatedEntityType.SYSTEM,
      relatedEntityId: orgId,
      files,
      profile: 'documentsAndImages',
      documentType: 'SUPPORT_TICKET',
      tags: [`support-ticket:${ticket.id}`],
    });

    const attachments = saved.map((file) =>
      this.attachmentRepository.create({
        ticketId: ticket.id,
        messageId,
        internalNoteId,
        fileId: file.id,
        uploadedByUserId: userId,
      }),
    );
    await this.attachmentRepository.save(attachments);

    const savedAttachments = await this.attachmentRepository.find({
      where: { id: In(attachments.map((attachment) => attachment.id)) },
      relations: { file: true, uploadedByUser: true },
    });

    const linkLabel = messageId
      ? 'reply'
      : internalNoteId
        ? 'internal note'
        : 'ticket';

    await this.recordEvent({
      orgId,
      ticketId: ticket.id,
      eventType: SupportTicketEventType.REPLY_ADDED,
      actorUserId: userId,
      message: `${saved.length} attachment(s) added to the ${linkLabel}.`,
      metadata: {
        fileIds: saved.map((file) => file.id),
        messageId,
        internalNoteId,
      },
    });

    this.supportTicketNotificationService.notifyAttachmentsAdded(
      this.toNotificationContext(ticket),
      userId,
      saved.length,
    );

    return successResponse(
      savedAttachments.map(toSupportTicketAttachmentDto),
      'Attachments uploaded',
    );
  }

  async removeAttachment(
    ticketId: string,
    attachmentId: string,
    user: AuthTokenPayload,
  ) {
    const ticket = await this.assertTicketAccess(ticketId, user);
    const { userId } = this.assertUserContext(user);

    const attachment = await this.attachmentRepository.findOne({
      where: { id: attachmentId, ticketId: ticket.id },
      relations: { file: true },
    });

    if (!attachment) {
      throw new NotFoundException('Attachment not found.');
    }

    const canManage = await this.canManageAttachments(user);
    const isUploader = attachment.uploadedByUserId === userId;
    if (!canManage && !isUploader) {
      throw new ForbiddenException('You cannot remove this attachment.');
    }

    await this.attachmentRepository.softRemove(attachment);

    await this.recordEvent({
      orgId: ticket.orgId,
      ticketId: ticket.id,
      eventType: SupportTicketEventType.ATTACHMENT_REMOVED,
      actorUserId: userId,
      message: 'An attachment was removed from the ticket.',
      metadata: {
        attachmentId: attachment.id,
        fileId: attachment.fileId,
        originalFilename: attachment.file?.originalFilename ?? null,
      },
    });

    return this.findOneDetail(ticketId, user);
  }

  /**
   * Resolves an attachment for streaming. Authorization follows ticket access
   * so requesters (DSP/Care Coordinator) can read what they uploaded without
   * needing the FILES module permission.
   */
  async resolveAttachmentDownload(
    ticketId: string,
    attachmentId: string,
    user: AuthTokenPayload,
  ) {
    const ticket = await this.assertTicketAccess(ticketId, user);

    const attachment = await this.attachmentRepository.findOne({
      where: { id: attachmentId, ticketId: ticket.id },
      relations: { file: true },
    });

    if (!attachment?.file) {
      throw new NotFoundException('Attachment not found.');
    }

    return attachment.file;
  }
}
