import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Roles, RbacModule, UserStatus } from '@common/constants';
import { combineName } from '@common/utils';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailService } from '@shared/mail/mail.service';
import { In, Repository } from 'typeorm';
import {
  SUPPORT_TICKET_CONCLUDING_STATUSES,
  SUPPORT_TICKET_MESSAGES,
  SupportTicketSource,
  SupportTicketStatus,
} from './constants/support-ticket.constants';
import { ACCOUNT_DELETION_MESSAGES } from './constants/account-deletion.constants';
import {
  supportTicketNotificationChannel,
  withSupportTicketDeepLink,
} from './utils/support-ticket-notification-deep-link.util';

export type SupportTicketNotificationContext = {
  id: string;
  orgId: string;
  ticketNumber: string;
  subject: string;
  requesterUserId: string | null;
  assignedToUserId: string | null;
  source?: SupportTicketSource | null;
};

type SupportTicketUpdateEmailCopy = {
  subject: string;
  heading: string;
  message: string;
};

@Injectable()
export class SupportTicketNotificationService {
  private readonly logger = new Logger(SupportTicketNotificationService.name);

  constructor(
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RolePermission)
    private readonly permissionRepository: Repository<RolePermission>,
  ) {}

  private formatTicketLabel(ctx: SupportTicketNotificationContext): string {
    return `${ctx.ticketNumber}: ${ctx.subject}`;
  }

  private uniqueRecipients(
    userIds: Array<string | null | undefined>,
    excludeUserIds: Array<string | null | undefined> = [],
  ): string[] {
    const excluded = new Set(excludeUserIds.filter(Boolean) as string[]);
    return [...new Set(userIds.filter(Boolean) as string[])].filter(
      (userId) => !excluded.has(userId),
    );
  }

  private async findSupportStaffUserIds(orgId: string): Promise<string[]> {
    const adminUsers = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('role.slug IN (:...roles)', {
        roles: [Roles.ADMIN, Roles.SUPERADMIN],
      })
      .select(['user.id'])
      .getMany();

    const supportPermissions = await this.permissionRepository.find({
      where: {
        module: RbacModule.SUPPORT_TICKETS,
        canEdit: true,
      },
      select: { roleId: true },
    });

    const supportRoleIds = [
      ...new Set(supportPermissions.map((permission) => permission.roleId)),
    ];

    let supportUsers: Array<{ id: string }> = [];
    if (supportRoleIds.length > 0) {
      supportUsers = await this.userRepository
        .createQueryBuilder('user')
        .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
          orgId,
        })
        .where('user.deletedAt IS NULL')
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('user.roleId IN (:...roleIds)', { roleIds: supportRoleIds })
        .select(['user.id'])
        .getMany();
    }

    return this.uniqueRecipients([
      ...adminUsers.map((user) => user.id),
      ...supportUsers.map((user) => user.id),
    ]);
  }

  private async emitToUsers(
    userIds: string[],
    title: string,
    message: string,
    ticketId: string,
  ): Promise<void> {
    if (userIds.length === 0) {
      return;
    }

    const linkedMessage = withSupportTicketDeepLink(message, ticketId);

    await this.notificationService.saveAndEmitBulkNotifications(
      userIds.map((userId) => ({
        userId,
        event: NotificatinEvent.SUPPORT_TICKET_UPDATE,
        title,
        message: linkedMessage,
        channel: supportTicketNotificationChannel(ticketId),
        status: NotificationStatus.UNREAD,
      })),
    );
  }

  private runSafely(task: () => Promise<void>): void {
    void task().catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : 'unknown notification error';
      this.logger.warn(`Support ticket notification failed: ${message}`);
    });
  }

  private async sendConclusionEmail(
    ctx: SupportTicketNotificationContext,
    statusLabel: string,
    conclusion: string,
  ): Promise<void> {
    if (!ctx.requesterUserId) {
      return;
    }

    const requester = await this.userRepository.findOne({
      where: {
        id: ctx.requesterUserId,
        status: UserStatus.ACTIVE,
      },
      // An account deletion request is usually closed after the admin has
      // already removed (soft-deleted) the account; still tell the requester.
      withDeleted: ctx.source === SupportTicketSource.ACCOUNT_DELETION,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
      },
    });

    if (!requester?.email?.trim()) {
      return;
    }

    const requesterName =
      combineName({ names: [requester.firstName, requester.lastName] }) ||
      requester.email;

    await this.mailService.sendSupportTicketConclusionMail({
      to: requester.email,
      subject: SUPPORT_TICKET_MESSAGES.EMAIL_SUBJECT(
        ctx.ticketNumber,
        statusLabel,
      ),
      requesterName,
      ticketNumber: ctx.ticketNumber,
      ticketSubject: ctx.subject,
      statusLabel,
      conclusion,
    });
  }

  private async sendUpdateEmails(
    ctx: SupportTicketNotificationContext,
    userIds: string[],
    copy: SupportTicketUpdateEmailCopy,
  ): Promise<void> {
    const recipientIds = this.uniqueRecipients(userIds);
    if (recipientIds.length === 0) {
      return;
    }

    const recipients = await this.userRepository.find({
      where: {
        id: In(recipientIds),
        status: UserStatus.ACTIVE,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
      },
    });

    const deliveries = recipients
      .filter((recipient) => recipient.email?.trim())
      .map((recipient) => {
        const recipientName =
          combineName({
            names: [recipient.firstName, recipient.lastName],
          }) || recipient.email;

        return this.mailService.sendSupportTicketUpdateMail({
          to: recipient.email,
          subject: copy.subject,
          recipientName,
          heading: copy.heading,
          message: copy.message,
          ticketNumber: ctx.ticketNumber,
          ticketSubject: ctx.subject,
        });
      });

    await Promise.allSettled(deliveries);
  }

  notifyTicketCreated(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
  ): void {
    this.runSafely(async () => {
      const staffRecipients = this.uniqueRecipients(
        await this.findSupportStaffUserIds(ctx.orgId),
        [actorUserId],
      );
      await this.emitToUsers(
        staffRecipients,
        'New technical support ticket',
        `A new technical support ticket was created — ${this.formatTicketLabel(ctx)}.`,
        ctx.id,
      );

      // Confirm to the requester (often a DSP via Help Chat). They may not
      // have Technical Support UI access — the frontend treats this as informational.
      // Skip anyone already covered by the staff broadcast.
      const requesterRecipients = this.uniqueRecipients(
        [ctx.requesterUserId],
        staffRecipients,
      );
      if (requesterRecipients.length > 0) {
        await this.emitToUsers(
          requesterRecipients,
          'Technical support ticket submitted',
          `Your technical support ticket was created — ${this.formatTicketLabel(ctx)}. Our team will follow up.`,
          ctx.id,
        );
      }
    });

    this.runSafely(async () => {
      const staffRecipients = this.uniqueRecipients(
        await this.findSupportStaffUserIds(ctx.orgId),
        [actorUserId],
      );
      const requesterRecipients = this.uniqueRecipients(
        [ctx.requesterUserId],
        staffRecipients,
      );
      const emailCopy = SUPPORT_TICKET_MESSAGES.EMAIL.CREATED;

      await Promise.all([
        this.sendUpdateEmails(ctx, staffRecipients, {
          subject: emailCopy.STAFF_SUBJECT(ctx.ticketNumber),
          heading: emailCopy.STAFF_HEADING,
          message: emailCopy.STAFF_MESSAGE,
        }),
        this.sendUpdateEmails(ctx, requesterRecipients, {
          subject: emailCopy.REQUESTER_SUBJECT(ctx.ticketNumber),
          heading: emailCopy.REQUESTER_HEADING,
          message: emailCopy.REQUESTER_MESSAGE,
        }),
      ]);
    });
  }

  private async findSuperAdminUserIds(orgId: string): Promise<string[]> {
    const superAdmins = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .where('user.deletedAt IS NULL')
      .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('role.slug = :superadmin', { superadmin: Roles.SUPERADMIN })
      .select(['user.id'])
      .getMany();

    return this.uniqueRecipients(superAdmins.map((user) => user.id));
  }

  /**
   * Account deletion request: notify the org's admins / support staff (or,
   * when the requester is an admin themselves, the SuperAdmins) and confirm
   * to the requester. Mirrors `notifyTicketCreated`.
   */
  notifyAccountDeletionRequested(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
    options: { escalateToSuperAdmin?: boolean } = {},
  ): void {
    const resolveStaffRecipients = async (): Promise<string[]> => {
      if (options.escalateToSuperAdmin) {
        const superAdmins = this.uniqueRecipients(
          await this.findSuperAdminUserIds(ctx.orgId),
          [actorUserId],
        );
        if (superAdmins.length > 0) {
          return superAdmins;
        }
      }
      return this.uniqueRecipients(
        await this.findSupportStaffUserIds(ctx.orgId),
        [actorUserId],
      );
    };

    const copy = ACCOUNT_DELETION_MESSAGES;

    this.runSafely(async () => {
      const staffRecipients = await resolveStaffRecipients();
      await this.emitToUsers(
        staffRecipients,
        copy.NOTIFICATION.STAFF_TITLE,
        copy.NOTIFICATION.STAFF_MESSAGE(this.formatTicketLabel(ctx)),
        ctx.id,
      );

      const requesterRecipients = this.uniqueRecipients(
        [ctx.requesterUserId],
        staffRecipients,
      );
      await this.emitToUsers(
        requesterRecipients,
        copy.NOTIFICATION.REQUESTER_TITLE,
        copy.NOTIFICATION.REQUESTER_MESSAGE(this.formatTicketLabel(ctx)),
        ctx.id,
      );

      await Promise.all([
        this.sendUpdateEmails(ctx, staffRecipients, {
          subject: copy.EMAIL.STAFF_SUBJECT(ctx.ticketNumber),
          heading: copy.EMAIL.STAFF_HEADING,
          message: copy.EMAIL.STAFF_MESSAGE,
        }),
        this.sendUpdateEmails(ctx, requesterRecipients, {
          subject: copy.EMAIL.REQUESTER_SUBJECT(ctx.ticketNumber),
          heading: copy.EMAIL.REQUESTER_HEADING,
          message: copy.EMAIL.REQUESTER_MESSAGE,
        }),
      ]);
    });
  }

  notifyTicketAssigned(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
  ): void {
    this.runSafely(async () => {
      if (!ctx.assignedToUserId) {
        return;
      }

      await this.emitToUsers(
        this.uniqueRecipients([ctx.assignedToUserId], [actorUserId]),
        'Technical support ticket assigned',
        `You were assigned technical support ticket ${this.formatTicketLabel(ctx)}.`,
        ctx.id,
      );
    });

    const assigneeRecipients = this.uniqueRecipients(
      [ctx.assignedToUserId],
      [actorUserId],
    );
    const emailCopy = SUPPORT_TICKET_MESSAGES.EMAIL.ASSIGNED;
    this.runSafely(() =>
      this.sendUpdateEmails(ctx, assigneeRecipients, {
        subject: emailCopy.SUBJECT(ctx.ticketNumber),
        heading: emailCopy.HEADING,
        message: emailCopy.MESSAGE,
      }),
    );
  }

  notifyTicketReply(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
  ): void {
    this.runSafely(async () => {
      const recipients: string[] = [];
      const isRequesterReply = ctx.requesterUserId === actorUserId;

      if (isRequesterReply) {
        recipients.push(...this.uniqueRecipients([ctx.assignedToUserId]));
        const supportStaff = await this.findSupportStaffUserIds(ctx.orgId);
        recipients.push(...supportStaff);
      } else {
        recipients.push(...this.uniqueRecipients([ctx.requesterUserId]));
        if (ctx.assignedToUserId && ctx.assignedToUserId !== actorUserId) {
          recipients.push(ctx.assignedToUserId);
        }
      }

      await this.emitToUsers(
        this.uniqueRecipients(recipients, [actorUserId]),
        'New technical support ticket reply',
        `A new reply was added to ${this.formatTicketLabel(ctx)}.`,
        ctx.id,
      );
    });

    this.runSafely(async () => {
      const recipients: string[] = [];
      const isRequesterReply = ctx.requesterUserId === actorUserId;

      if (isRequesterReply) {
        recipients.push(...this.uniqueRecipients([ctx.assignedToUserId]));
        recipients.push(...(await this.findSupportStaffUserIds(ctx.orgId)));
      } else {
        recipients.push(...this.uniqueRecipients([ctx.requesterUserId]));
        if (ctx.assignedToUserId && ctx.assignedToUserId !== actorUserId) {
          recipients.push(ctx.assignedToUserId);
        }
      }

      const emailCopy = SUPPORT_TICKET_MESSAGES.EMAIL.REPLY;
      await this.sendUpdateEmails(
        ctx,
        this.uniqueRecipients(recipients, [actorUserId]),
        {
          subject: emailCopy.SUBJECT(ctx.ticketNumber),
          heading: emailCopy.HEADING,
          message: emailCopy.MESSAGE,
        },
      );
    });
  }

  notifyTicketStatusChanged(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
    status: SupportTicketStatus,
    conclusion?: string | null,
  ): void {
    const statusLabel = status.replace(/_/g, ' ').toLowerCase();
    const isConcluded = SUPPORT_TICKET_CONCLUDING_STATUSES.has(status);
    const trimmedConclusion = conclusion?.trim();

    this.runSafely(async () => {
      const recipients = this.uniqueRecipients(
        [ctx.requesterUserId, ctx.assignedToUserId],
        [actorUserId],
      );

      const title = isConcluded
        ? status === SupportTicketStatus.RESOLVED
          ? SUPPORT_TICKET_MESSAGES.NOTIFICATION_TITLE.RESOLVED
          : SUPPORT_TICKET_MESSAGES.NOTIFICATION_TITLE.CLOSED
        : SUPPORT_TICKET_MESSAGES.NOTIFICATION_TITLE.STATUS_UPDATED;

      const message =
        isConcluded && trimmedConclusion
          ? SUPPORT_TICKET_MESSAGES.NOTIFICATION_CONCLUSION(
              this.formatTicketLabel(ctx),
              statusLabel,
              trimmedConclusion,
            )
          : SUPPORT_TICKET_MESSAGES.NOTIFICATION_STATUS(
              this.formatTicketLabel(ctx),
              statusLabel,
            );

      await this.emitToUsers(recipients, title, message, ctx.id);
    });

    if (isConcluded && trimmedConclusion) {
      this.runSafely(() =>
        this.sendConclusionEmail(ctx, statusLabel, trimmedConclusion),
      );
    }
  }

  notifyInternalNoteAdded(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
  ): void {
    this.runSafely(async () => {
      const recipients = this.uniqueRecipients(
        [
          ctx.assignedToUserId,
          ...(await this.findSupportStaffUserIds(ctx.orgId)),
        ],
        [actorUserId, ctx.requesterUserId],
      );

      await this.emitToUsers(
        recipients,
        'Technical support ticket internal note',
        `An internal note was added to ${this.formatTicketLabel(ctx)}.`,
        ctx.id,
      );
    });
  }

  notifyAttachmentsAdded(
    ctx: SupportTicketNotificationContext,
    actorUserId: string,
    attachmentCount: number,
  ): void {
    this.runSafely(async () => {
      const recipients = this.uniqueRecipients(
        [ctx.requesterUserId, ctx.assignedToUserId],
        [actorUserId],
      );

      const label =
        attachmentCount === 1
          ? '1 attachment'
          : `${attachmentCount} attachments`;

      await this.emitToUsers(
        recipients,
        'Technical support ticket attachment added',
        `${label} added to ${this.formatTicketLabel(ctx)}.`,
        ctx.id,
      );
    });
  }
}
