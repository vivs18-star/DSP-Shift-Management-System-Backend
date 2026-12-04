import { SupportTicketStatus } from './constants/support-ticket.constants';
import {
  SupportTicketNotificationContext,
  SupportTicketNotificationService,
} from './support-ticket-notification.service';

const flushNotifications = async () => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
};

describe('SupportTicketNotificationService email delivery', () => {
  const requesterId = '11111111-1111-1111-1111-111111111111';
  const assigneeId = '22222222-2222-2222-2222-222222222222';
  const actorId = '33333333-3333-3333-3333-333333333333';
  const ctx: SupportTicketNotificationContext = {
    id: '44444444-4444-4444-4444-444444444444',
    orgId: '55555555-5555-5555-5555-555555555555',
    ticketNumber: 'RG-42',
    subject: 'Test ticket',
    requesterUserId: requesterId,
    assignedToUserId: assigneeId,
  };

  const notificationService = {
    saveAndEmitBulkNotifications: jest.fn().mockResolvedValue(undefined),
  };
  const mailService = {
    sendSupportTicketUpdateMail: jest.fn().mockResolvedValue(undefined),
    sendSupportTicketConclusionMail: jest.fn().mockResolvedValue(undefined),
  };
  const supportStaffQueryBuilder = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
  };
  const userRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn().mockReturnValue(supportStaffQueryBuilder),
  };
  const permissionRepository = {
    find: jest.fn().mockResolvedValue([]),
  };

  const service = new SupportTicketNotificationService(
    notificationService as never,
    mailService as never,
    userRepository as never,
    permissionRepository as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    supportStaffQueryBuilder.getMany.mockResolvedValue([]);
  });

  it('emails the requester when a ticket is created', async () => {
    userRepository.find.mockResolvedValue([
      {
        id: requesterId,
        firstName: 'Ticket',
        lastName: 'Requester',
        email: 'requester@example.com',
      },
    ]);

    service.notifyTicketCreated(ctx, requesterId);
    await flushNotifications();

    expect(mailService.sendSupportTicketUpdateMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'requester@example.com',
        ticketNumber: ctx.ticketNumber,
        ticketSubject: ctx.subject,
      }),
    );
  });

  it('emails the new assignee when another user assigns a ticket', async () => {
    userRepository.find.mockResolvedValue([
      {
        id: assigneeId,
        firstName: 'Case',
        lastName: 'Owner',
        email: 'owner@example.com',
      },
    ]);

    service.notifyTicketAssigned(ctx, actorId);
    await flushNotifications();

    expect(mailService.sendSupportTicketUpdateMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'owner@example.com',
        ticketNumber: ctx.ticketNumber,
        ticketSubject: ctx.subject,
      }),
    );
  });

  it('emails requester and assignee when staff adds a reply', async () => {
    userRepository.find.mockResolvedValue([
      {
        id: requesterId,
        firstName: 'Ticket',
        lastName: 'Requester',
        email: 'requester@example.com',
      },
      {
        id: assigneeId,
        firstName: 'Case',
        lastName: 'Owner',
        email: 'owner@example.com',
      },
    ]);

    service.notifyTicketReply(ctx, actorId);
    await flushNotifications();

    expect(mailService.sendSupportTicketUpdateMail).toHaveBeenCalledTimes(2);
    expect(mailService.sendSupportTicketUpdateMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'requester@example.com' }),
    );
    expect(mailService.sendSupportTicketUpdateMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'owner@example.com' }),
    );
  });

  it('notifies org support staff and confirms to the requester on an account deletion request', async () => {
    const adminId = '66666666-6666-6666-6666-666666666666';
    supportStaffQueryBuilder.getMany.mockResolvedValue([{ id: adminId }]);
    userRepository.find.mockResolvedValue([]);

    service.notifyAccountDeletionRequested(
      { ...ctx, assignedToUserId: null },
      requesterId,
    );
    await flushNotifications();
    await flushNotifications();

    const batches = notificationService.saveAndEmitBulkNotifications.mock
      .calls as Array<[Array<{ userId: string; title: string }>]>;
    const notified = batches.flatMap(([items]) => items);
    expect(notified).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: adminId,
          title: 'New account deletion request',
        }),
        expect.objectContaining({
          userId: requesterId,
          title: 'Account deletion requested',
        }),
      ]),
    );
  });

  it('emails the requester with a conclusion when resolved', async () => {
    userRepository.findOne.mockResolvedValue({
      id: requesterId,
      firstName: 'Ticket',
      lastName: 'Requester',
      email: 'requester@example.com',
    });

    service.notifyTicketStatusChanged(
      ctx,
      actorId,
      SupportTicketStatus.RESOLVED,
      'Issue fixed.',
    );
    await flushNotifications();

    expect(mailService.sendSupportTicketConclusionMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'requester@example.com',
        conclusion: 'Issue fixed.',
      }),
    );
  });
});
