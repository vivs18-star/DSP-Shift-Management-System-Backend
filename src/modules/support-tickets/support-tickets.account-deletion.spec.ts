import { ConflictException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { User } from '@modules/user/entities/user.entity';
import {
  SupportTicketSource,
  SupportTicketStatus,
} from './constants/support-ticket.constants';
import { ACCOUNT_DELETION_MESSAGES } from './constants/account-deletion.constants';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketNumberCounter } from './entities/support-ticket-number-counter.entity';
import { SupportTicketsService } from './support-tickets.service';

describe('SupportTicketsService account deletion requests', () => {
  const userId = '11111111-1111-1111-1111-111111111111';
  const orgId = '22222222-2222-2222-2222-222222222222';
  const authUser = { id: userId, org_id: orgId, role: Roles.DSP };

  let pendingTicket: Partial<SupportTicket> | null;
  let savedEntities: Array<{ entity: unknown; data: Record<string, unknown> }>;

  const manager = {
    findOne: jest.fn((entity: unknown) => {
      if (entity === User) return Promise.resolve({ id: userId });
      if (entity === SupportTicket) return Promise.resolve(pendingTicket);
      if (entity === SupportTicketNumberCounter) {
        return Promise.resolve({ orgId, lastNumber: 6 });
      }
      return Promise.resolve(null);
    }),
    create: jest.fn((entity: unknown, data: Record<string, unknown>) => {
      savedEntities.push({ entity, data });
      return { ...data };
    }),
    save: jest.fn((value: Record<string, unknown>) =>
      Promise.resolve({
        id: '33333333-3333-3333-3333-333333333333',
        createdAt: new Date('2026-11-14T10:00:00.000Z'),
        ...value,
      }),
    ),
  };

  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const ticketRepository = { manager };
  const userRepository = { findOne: jest.fn() };
  const notificationService = {
    notifyAccountDeletionRequested: jest.fn(),
    notifyTicketCreated: jest.fn(),
  };
  const githubService = { createIssueForTicket: jest.fn() };

  const service = new SupportTicketsService(
    dataSource as never,
    ticketRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    userRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    notificationService as never,
    githubService as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    pendingTicket = null;
    savedEntities = [];
    userRepository.findOne.mockResolvedValue({
      id: userId,
      firstName: 'Dana',
      lastName: 'Caregiver',
      email: 'dana@example.com',
      role: { slug: Roles.DSP, name: 'DSP' },
    });
  });

  it('creates an ACCOUNT_DELETION ticket, notifies admins, and returns the pending state', async () => {
    const result = await service.requestAccountDeletion(authUser, {
      reason: '  Leaving the agency  ',
    });

    const ticketData = savedEntities.find(
      (entry) => entry.entity === SupportTicket,
    )?.data;
    expect(ticketData).toEqual(
      expect.objectContaining({
        orgId,
        source: SupportTicketSource.ACCOUNT_DELETION,
        status: SupportTicketStatus.OPEN,
        requesterUserId: userId,
        ticketNumber: 'RG-7',
      }),
    );
    expect(ticketData?.metadata).toEqual(
      expect.objectContaining({
        type: 'account_deletion',
        reason: 'Leaving the agency',
        escalatedToSuperAdmin: false,
      }),
    );
    expect(String(ticketData?.description)).toContain('Leaving the agency');

    expect(
      notificationService.notifyAccountDeletionRequested,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId,
        requesterUserId: userId,
        source: SupportTicketSource.ACCOUNT_DELETION,
      }),
      userId,
      { escalateToSuperAdmin: false },
    );
    expect(githubService.createIssueForTicket).not.toHaveBeenCalled();

    expect(result.message).toBe(ACCOUNT_DELETION_MESSAGES.CREATED);
    expect(result.data).toEqual(
      expect.objectContaining({
        pending: true,
        requestedAt: new Date('2026-11-14T10:00:00.000Z'),
        ticketNumber: 'RG-7',
      }),
    );
  });

  it('rejects a duplicate request while one is pending', async () => {
    pendingTicket = {
      id: 'existing',
      status: SupportTicketStatus.OPEN,
      source: SupportTicketSource.ACCOUNT_DELETION,
    };

    await expect(
      service.requestAccountDeletion(authUser, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      notificationService.notifyAccountDeletionRequested,
    ).not.toHaveBeenCalled();
  });

  it('escalates requests from organization admins to SuperAdmin', async () => {
    userRepository.findOne.mockResolvedValue({
      id: userId,
      firstName: 'Avery',
      lastName: 'Admin',
      email: 'avery@example.com',
      role: { slug: Roles.ADMIN, name: 'Admin' },
    });

    await service.requestAccountDeletion(
      { ...authUser, role: Roles.ADMIN },
      {},
    );

    expect(
      notificationService.notifyAccountDeletionRequested,
    ).toHaveBeenCalledWith(expect.anything(), userId, {
      escalateToSuperAdmin: true,
    });
  });

  it('reports the pending request for Profile Settings', async () => {
    const requestedAt = new Date('2026-11-10T08:00:00.000Z');
    pendingTicket = {
      id: 'existing',
      ticketNumber: 'RG-3',
      status: SupportTicketStatus.IN_PROGRESS,
      createdAt: requestedAt,
    };

    const result = await service.getAccountDeletionRequest(authUser);

    expect(result.data).toEqual({
      pending: true,
      requestedAt,
      ticketId: 'existing',
      ticketNumber: 'RG-3',
      status: SupportTicketStatus.IN_PROGRESS,
    });
  });

  it('reports no pending request when none exists', async () => {
    const result = await service.getAccountDeletionRequest(authUser);

    expect(result.data).toEqual(
      expect.objectContaining({ pending: false, requestedAt: null }),
    );
  });
});
