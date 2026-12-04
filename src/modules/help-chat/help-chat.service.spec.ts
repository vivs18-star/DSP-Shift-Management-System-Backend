import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { HelpChatService } from './help-chat.service';
import { HELP_CHAT_MESSAGE_RATE_LIMIT } from './constants/help-chat.constants';
import { HelpChatSessionStatus } from './entities/help-chat-session.entity';
import { HelpChatMessageRole } from './entities/help-chat-message.entity';
import { AuthTokenPayload } from '@common/types';
import { AgentRouter } from './action-agent/agent-router';

describe('HelpChatService', () => {
  let service: HelpChatService;
  let sessionRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let messageRepo: {
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let supportTicketsService: {
    notifyHelpChatTicketCreated: jest.Mock;
    getRequesterConversation: jest.Mock;
    addRequesterReply: jest.Mock;
    findOpenHelpChatTicketForSession: jest.Mock;
  };

  let actionAgent: { handle: jest.Mock };
  const agentRouter = new AgentRouter();

  const user: AuthTokenPayload = {
    id: 'user-1',
    org_id: 'org-1',
    role: 'dsp',
    login_key: 'login-1',
  };

  const rateLimitQb = (count: number) => {
    const qb = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(count),
    };
    return qb;
  };

  beforeEach(() => {
    process.env.HELP_CHAT_ENABLED = 'true';
    sessionRepo = {
      findOne: jest.fn(),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      create: jest.fn((value) => value),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      save: jest.fn((value) => ({ id: 'session-1', ...value })),
      createQueryBuilder: jest.fn(),
    };
    messageRepo = {
      find: jest.fn().mockResolvedValue([]),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      create: jest.fn((value) => value),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      save: jest.fn((value) => ({ id: 'message-1', ...value })),
      createQueryBuilder: jest.fn(() => rateLimitQb(0)),
    };
    supportTicketsService = {
      notifyHelpChatTicketCreated: jest.fn().mockResolvedValue(true),
      getRequesterConversation: jest.fn().mockResolvedValue({
        ticket: { localId: 'ticket-1', ticketNumber: 'RG-1' },
        messages: [],
      }),
      addRequesterReply: jest.fn(),
      findOpenHelpChatTicketForSession: jest.fn().mockResolvedValue(null),
    };
    actionAgent = {
      handle: jest.fn().mockResolvedValue({
        agent: 'action',
        answer: 'You have 1 shift today.',
        toolsUsed: ['get_my_shifts'],
        grounded: true,
        fallbackReason: null,
      }),
    };
    service = new HelpChatService(
      sessionRepo as never,
      messageRepo as never,
      supportTicketsService as never,
      agentRouter,
      actionAgent as never,
    );
  });

  afterEach(() => {
    delete process.env.HELP_CHAT_ENABLED;
  });

  it('creates active session for login key', async () => {
    sessionRepo.findOne.mockResolvedValue(null);

    const result = await service.getOrCreateActiveSession(user);

    expect(result.created).toBe(true);
    expect(sessionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        orgId: 'org-1',
        loginKey: 'login-1',
        status: HelpChatSessionStatus.ACTIVE,
      }),
    );
  });

  it('reuses active session for same login key', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ACTIVE,
    });

    const result = await service.getOrCreateActiveSession(user);

    expect(result.created).toBe(false);
    expect(result.session.id).toBe('session-1');
  });

  it('ends active session on logout', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ACTIVE,
    });

    const result = await service.endActiveSession(user);

    expect(result.ended).toBe(true);
    expect(sessionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        status: HelpChatSessionStatus.ENDED,
      }),
    );
  });

  it('rejects help chat when login key is missing from token', async () => {
    const legacyUser = { ...user, login_key: undefined };

    await expect(
      service.getOrCreateActiveSession(legacyUser),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects access to session owned by another user', async () => {
    sessionRepo.findOne.mockResolvedValue(null);

    await expect(
      service.getSessionWithMessages('session-1', user),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows reading an ended session for the owner', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ENDED,
      humanHandoffActive: false,
      supportTicketId: null,
      loginKey: 'login-old',
    });
    messageRepo.find.mockResolvedValue([
      {
        id: 'm1',
        role: HelpChatMessageRole.USER,
        content: 'Earlier question',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ]);

    const result = await service.getSessionWithMessages('session-1', user);

    expect(result.session.id).toBe('session-1');
    expect(result.messages).toHaveLength(1);
    expect(result.liveConversation).toBeNull();
  });

  it('rejects sending to an ended session', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ENDED,
      loginKey: 'login-1',
    });

    await expect(
      service.sendMessage('session-1', { message: 'Hello' }, user),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists owned sessions with first-user-message preview', async () => {
    const sessionQb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          id: 'session-a',
          status: HelpChatSessionStatus.ENDED,
          humanHandoffActive: true,
          supportTicketId: 'ticket-1',
          startedAt: new Date('2026-01-01T10:00:00Z'),
          endedAt: new Date('2026-01-01T11:00:00Z'),
          lastMessageAt: new Date('2026-01-01T10:30:00Z'),
        },
      ]),
    };
    sessionRepo.createQueryBuilder.mockReturnValue(sessionQb);

    const messageQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawMany: jest
        .fn()
        .mockResolvedValue([
          { session_id: 'session-a', content: 'How do I clock in?' },
        ]),
    };
    messageRepo.createQueryBuilder.mockReturnValue(messageQb);

    const result = await service.listMySessions(user);

    expect(result).toEqual([
      expect.objectContaining({
        sessionId: 'session-a',
        status: HelpChatSessionStatus.ENDED,
        humanHandoffActive: true,
        preview: 'How do I clock in?',
      }),
    ]);
  });

  it('returns empty list when user has no sessions with messages', async () => {
    const sessionQb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    sessionRepo.createQueryBuilder.mockReturnValue(sessionQb);

    await expect(service.listMySessions(user)).resolves.toEqual([]);
  });

  it('resumes an ended session and ends the current active one', async () => {
    const endedSession = {
      id: 'session-old',
      status: HelpChatSessionStatus.ENDED,
      loginKey: 'login-old',
      humanHandoffActive: false,
      supportTicketId: null,
      endedAt: new Date('2026-01-01T11:00:00Z'),
    };
    const currentActive = {
      id: 'session-current',
      status: HelpChatSessionStatus.ACTIVE,
      loginKey: 'login-1',
    };

    sessionRepo.findOne
      .mockResolvedValueOnce(endedSession) // getOwnedSession
      .mockResolvedValueOnce(currentActive) // current active for login
      .mockResolvedValueOnce({
        ...endedSession,
        status: HelpChatSessionStatus.ACTIVE,
        loginKey: 'login-1',
        endedAt: null,
      }); // getOwnedSession inside getSessionWithMessages
    messageRepo.find.mockResolvedValue([
      {
        id: 'm1',
        role: HelpChatMessageRole.USER,
        content: 'Earlier question',
        createdAt: new Date('2026-01-01T10:00:00Z'),
      },
    ]);

    const result = await service.resumeSession('session-old', user);

    expect(result.resumed).toBe(true);
    expect(sessionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'session-current',
        status: HelpChatSessionStatus.ENDED,
      }),
    );
    expect(sessionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'session-old',
        status: HelpChatSessionStatus.ACTIVE,
        loginKey: 'login-1',
        endedAt: null,
      }),
    );
    expect(result.messages).toHaveLength(1);
    expect(result.starterPrompts.length).toBeGreaterThan(0);
  });

  it('stores user and assistant messages in active session', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ACTIVE,
      loginKey: 'login-1',
    });
    messageRepo.find.mockResolvedValue([
      {
        role: HelpChatMessageRole.ASSISTANT,
        content: 'They are on the dashboard.',
      },
      {
        role: HelpChatMessageRole.USER,
        content: 'Where are my shifts?',
      },
    ]);
    const askSpy = jest.spyOn(service['agentClient'], 'ask').mockResolvedValue({
      agent: 'help-agent',
      answer: 'Use the shift screen to clock in offline.',
      escalated: false,
      supportTicket: null,
      requiresConfirmation: false,
      sessionId: 'session-1',
      providerRequestId: 'session-1',
      grounded: true,
      fallbackReason: null,
      toolsUsed: ['knowledge', 'llm'],
    });

    const result = await service.sendMessage(
      'session-1',
      { message: 'How do I clock in offline?' },
      user,
    );

    expect(messageRepo.find).toHaveBeenCalledWith({
      where: { sessionId: 'session-1' },
      order: { createdAt: 'DESC' },
      take: 10,
    });
    expect(askSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'How do I clock in offline?',
        sessionId: 'session-1',
        messageHistory: [
          { role: 'user', content: 'Where are my shifts?' },
          { role: 'assistant', content: 'They are on the dashboard.' },
        ],
      }),
    );
    expect(messageRepo.save).toHaveBeenCalledTimes(2);
    expect(result.userMessage.role).toBe(HelpChatMessageRole.USER);
    expect(result.assistantMessage.content).toBe(
      'Use the shift screen to clock in offline.',
    );
    expect(result.assistantMessage.toolsUsed).toEqual(['knowledge', 'llm']);
  });

  it('stores and notifies for an AI-created support ticket', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ACTIVE,
      loginKey: 'login-1',
    });
    jest.spyOn(service['agentClient'], 'ask').mockResolvedValue({
      agent: 'support',
      answer: 'Ticket RG-42 was created.',
      escalated: true,
      supportTicket: {
        localId: 'ticket-42',
        ticketNumber: 'RG-42',
        referenceId: 'RG-42',
        status: 'OPEN',
        routedTeam: 'SUPPORT',
        issueCategory: 'GENERAL_SUPPORT',
      },
      requiresConfirmation: false,
      sessionId: 'session-1',
      providerRequestId: 'session-1',
      grounded: true,
      fallbackReason: null,
      toolsUsed: ['support'],
    });

    const result = await service.sendMessage(
      'session-1',
      { message: 'Please connect me to support.' },
      user,
    );

    expect(result.assistantMessage).toEqual(
      expect.objectContaining({
        escalated: true,
        supportTicketId: 'ticket-42',
        supportTicketNumber: 'RG-42',
      }),
    );
    expect(
      supportTicketsService.notifyHelpChatTicketCreated,
    ).toHaveBeenCalledWith('ticket-42', user);
  });

  describe('shared rate limit (LOW-SEC-06)', () => {
    beforeEach(() => {
      sessionRepo.findOne.mockResolvedValue({
        id: 'session-1',
        status: HelpChatSessionStatus.ACTIVE,
        loginKey: 'login-1',
      });
    });

    it('rejects with 429 when the stored message count is at the limit', async () => {
      const qb = rateLimitQb(HELP_CHAT_MESSAGE_RATE_LIMIT.maxRequests);
      messageRepo.createQueryBuilder.mockReturnValue(qb);
      const askSpy = jest.spyOn(service['agentClient'], 'ask');

      const error: unknown = await service
        .sendMessage('session-1', { message: 'Hello' }, user)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(askSpy).not.toHaveBeenCalled();
      expect(qb.where).toHaveBeenCalledWith('session.user_id = :userId', {
        userId: 'user-1',
      });
    });

    it('does not keep a per-process counter, so a new instance sees the same budget', async () => {
      messageRepo.createQueryBuilder.mockReturnValue(
        rateLimitQb(HELP_CHAT_MESSAGE_RATE_LIMIT.maxRequests),
      );
      const otherWorker = new HelpChatService(
        sessionRepo as never,
        messageRepo as never,
        supportTicketsService as never,
        agentRouter,
        actionAgent as never,
      );

      const error: unknown = await otherWorker
        .sendMessage('session-1', { message: 'Hello' }, user)
        .catch((e: unknown) => e);
      expect((error as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });
  });

  it('forwards escalate flag to the agent client', async () => {
    sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      status: HelpChatSessionStatus.ACTIVE,
      loginKey: 'login-1',
    });
    messageRepo.find.mockResolvedValue([]);
    const askSpy = jest.spyOn(service['agentClient'], 'ask').mockResolvedValue({
      agent: 'support',
      answer: 'Ticket RG-99 was created.',
      escalated: true,
      supportTicket: {
        localId: 'ticket-99',
        ticketNumber: 'RG-99',
        referenceId: 'RG-99',
        status: 'OPEN',
        routedTeam: 'SUPPORT',
        issueCategory: 'GENERAL_SUPPORT',
      },
      requiresConfirmation: false,
      sessionId: 'session-1',
      providerRequestId: 'session-1',
      grounded: true,
      fallbackReason: null,
      toolsUsed: ['support'],
    });

    await service.sendMessage(
      'session-1',
      { message: 'I need live support', escalate: true },
      user,
    );

    expect(askSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'I need live support',
        escalate: true,
      }),
    );
  });

  describe('MED-BUG-39: a timed-out escalation does not open a second ticket', () => {
    beforeEach(() => {
      sessionRepo.findOne.mockResolvedValue({
        id: 'session-1',
        status: HelpChatSessionStatus.ACTIVE,
        loginKey: 'login-1',
        humanHandoffActive: false,
        supportTicketId: null,
      });
      supportTicketsService.findOpenHelpChatTicketForSession.mockResolvedValue(
        { id: 'ticket-7', ticketNumber: 'RG-7' },
      );
    });

    it('requestLiveSupport reuses the open ticket and never asks the agent', async () => {
      const askSpy = jest.spyOn(service['agentClient'], 'ask');

      const result = await service.requestLiveSupport(
        'session-1',
        { message: 'I need live support' },
        user,
      );

      expect(askSpy).not.toHaveBeenCalled();
      expect(result.alreadyLive).toBe(true);
      expect(result.session).toEqual(
        expect.objectContaining({
          humanHandoffActive: true,
          supportTicketId: 'ticket-7',
        }),
      );
      expect(
        supportTicketsService.findOpenHelpChatTicketForSession,
      ).toHaveBeenCalledWith('session-1', user);
    });

    it('an escalate message joins the existing ticket conversation', async () => {
      const askSpy = jest.spyOn(service['agentClient'], 'ask');
      supportTicketsService.addRequesterReply.mockResolvedValue({ id: 'r1' });

      const result = await service.sendMessage(
        'session-1',
        { message: 'Still need help', escalate: true },
        user,
      );

      expect(askSpy).not.toHaveBeenCalled();
      expect(supportTicketsService.addRequesterReply).toHaveBeenCalledWith(
        'ticket-7',
        user,
        'Still need help',
      );
      expect(result.supportTicketId).toBe('ticket-7');
    });
  });

  describe('Action Agent routing (issue #509)', () => {
    beforeEach(() => {
      sessionRepo.findOne.mockResolvedValue({
        id: 'session-1',
        status: HelpChatSessionStatus.ACTIVE,
        loginKey: 'login-1',
      });
    });

    it('routes live data queries to the Action Agent instead of the external agent', async () => {
      const askSpy = jest.spyOn(service['agentClient'], 'ask');

      const result = await service.sendMessage(
        'session-1',
        { message: 'What are my shifts today?' },
        user,
      );

      expect(askSpy).not.toHaveBeenCalled();
      expect(actionAgent.handle).toHaveBeenCalledWith(
        {
          tool: 'get_my_shifts',
          args: expect.objectContaining({ range: 'today' }),
        },
        { orgId: 'org-1', userId: 'user-1', sessionId: 'session-1' },
      );
      expect(result.assistantMessage).toEqual(
        expect.objectContaining({
          content: 'You have 1 shift today.',
          agentName: 'action',
          toolsUsed: ['get_my_shifts'],
          grounded: true,
          escalated: false,
          supportTicketId: null,
        }),
      );
    });

    it('keeps knowledge questions on the external agent', async () => {
      const askSpy = jest
        .spyOn(service['agentClient'], 'ask')
        .mockResolvedValue({
          agent: 'knowledge',
          answer: 'Open the shift and tap Clock In.',
          escalated: false,
          supportTicket: null,
          requiresConfirmation: false,
          sessionId: 'session-1',
          providerRequestId: 'session-1',
          grounded: true,
          fallbackReason: null,
          toolsUsed: ['knowledge'],
        });

      await service.sendMessage(
        'session-1',
        { message: 'How do I clock in to my shift?' },
        user,
      );

      expect(actionAgent.handle).not.toHaveBeenCalled();
      expect(askSpy).toHaveBeenCalledTimes(1);
    });
  });
});
