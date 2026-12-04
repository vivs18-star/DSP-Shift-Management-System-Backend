import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthTokenPayload } from '@common/types';
import { IsNull, Repository } from 'typeorm';
import {
  HelpChatSession,
  HelpChatSessionStatus,
} from './entities/help-chat-session.entity';
import {
  HelpChatMessage,
  HelpChatMessageRole,
} from './entities/help-chat-message.entity';
import { getStarterPromptsForRole } from './constants/starter-prompts.constants';
import {
  HELP_CHAT_AGENT_MESSAGE_HISTORY_LIMIT,
  HELP_CHAT_MESSAGE_RATE_LIMIT,
} from './constants/help-chat.constants';
import {
  HelpChatAgentClient,
  HelpChatAgentMessageHistoryItem,
  HelpChatAgentResponse,
} from './help-chat-agent.client';
import { SendHelpChatMessageDto } from './dto/send-help-chat-message.dto';
import { RequestLiveSupportDto } from './dto/request-live-support.dto';
import { SupportTicketsService } from '@modules/support-tickets/support-tickets.service';
import { AgentRoute, AgentRouter } from './action-agent/agent-router';
import { ActionAgent } from './action-agent/action-agent';

@Injectable()
export class HelpChatService {
  private readonly logger = new Logger(HelpChatService.name);
  private readonly agentClient = new HelpChatAgentClient();

  constructor(
    @InjectRepository(HelpChatSession)
    private readonly sessionRepo: Repository<HelpChatSession>,
    @InjectRepository(HelpChatMessage)
    private readonly messageRepo: Repository<HelpChatMessage>,
    private readonly supportTicketsService: SupportTicketsService,
    private readonly agentRouter: AgentRouter,
    private readonly actionAgent: ActionAgent,
  ) {}

  isFeatureEnabled(): boolean {
    const flag = process.env.HELP_CHAT_ENABLED?.trim().toLowerCase();
    if (flag === 'false') {
      return false;
    }
    if (flag === 'true') {
      return true;
    }
    // Enabled by default unless explicitly turned off.
    return true;
  }

  assertFeatureEnabled(): void {
    if (!this.isFeatureEnabled()) {
      throw new ServiceUnavailableException('Help chat is not enabled.');
    }
  }

  private resolveLoginKey(user: AuthTokenPayload): string {
    if (user.login_key?.trim()) {
      return user.login_key.trim();
    }

    throw new ForbiddenException(
      'Help chat requires a fresh login session. Please sign out and sign in again.',
    );
  }

  private assertUserContext(user: AuthTokenPayload): {
    userId: string;
    orgId: string;
    role: string;
    loginKey: string;
  } {
    if (!user.id || !user.org_id) {
      throw new ForbiddenException('Unauthorized help chat access.');
    }

    return {
      userId: user.id,
      orgId: user.org_id,
      role: (user.role ?? 'user').toLowerCase(),
      loginKey: this.resolveLoginKey(user),
    };
  }

  /**
   * Per-user message budget (LOW-SEC-06). Counted from the user's stored
   * help-chat messages in Postgres rather than an in-memory map, so every PM2
   * worker and container shares one budget and a restart does not reset it.
   */
  private async assertRateLimit(userId: string): Promise<void> {
    const since = new Date(Date.now() - HELP_CHAT_MESSAGE_RATE_LIMIT.windowMs);
    const recent = await this.messageRepo
      .createQueryBuilder('message')
      .innerJoin('message.session', 'session')
      .where('session.user_id = :userId', { userId })
      .andWhere('message.role = :role', { role: HelpChatMessageRole.USER })
      .andWhere('message.created_at >= :since', { since })
      .getCount();

    if (recent >= HELP_CHAT_MESSAGE_RATE_LIMIT.maxRequests) {
      throw new HttpException(
        'Too many help chat messages. Please wait a moment and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async getOrCreateActiveSession(user: AuthTokenPayload) {
    this.assertFeatureEnabled();
    const { userId, orgId, role, loginKey } = this.assertUserContext(user);

    const existing = await this.sessionRepo.findOne({
      where: {
        userId,
        orgId,
        loginKey,
        status: HelpChatSessionStatus.ACTIVE,
        deletedAt: IsNull(),
      },
    });

    if (existing) {
      return {
        session: existing,
        starterPrompts: getStarterPromptsForRole(role),
        created: false,
      };
    }

    const session = this.sessionRepo.create({
      orgId,
      userId,
      loginKey,
      status: HelpChatSessionStatus.ACTIVE,
      humanHandoffActive: false,
      supportTicketId: null,
      startedAt: new Date(),
    });

    try {
      const saved = await this.sessionRepo.save(session);

      return {
        session: saved,
        starterPrompts: getStarterPromptsForRole(role),
        created: true,
      };
    } catch (error) {
      const isUniqueViolation =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: string }).code === '23505';

      if (!isUniqueViolation) {
        throw error;
      }

      const raced = await this.sessionRepo.findOne({
        where: {
          userId,
          orgId,
          loginKey,
          status: HelpChatSessionStatus.ACTIVE,
          deletedAt: IsNull(),
        },
      });

      if (!raced) {
        throw error;
      }

      return {
        session: raced,
        starterPrompts: getStarterPromptsForRole(role),
        created: false,
      };
    }
  }

  async endActiveSession(user: AuthTokenPayload) {
    if (!this.isFeatureEnabled()) {
      return { ended: false };
    }

    const { userId, orgId, loginKey } = this.assertUserContext(user);
    const active = await this.sessionRepo.findOne({
      where: {
        userId,
        orgId,
        loginKey,
        status: HelpChatSessionStatus.ACTIVE,
        deletedAt: IsNull(),
      },
    });

    if (!active) {
      return { ended: false };
    }

    active.status = HelpChatSessionStatus.ENDED;
    active.endedAt = new Date();
    await this.sessionRepo.save(active);
    return { ended: true, sessionId: active.id };
  }

  /**
   * Resume an owned past session as the active chat for this login.
   * Ends any other active session for the current login_key first.
   */
  async resumeSession(sessionId: string, user: AuthTokenPayload) {
    const session = await this.getOwnedSession(sessionId, user);
    const { userId, orgId, loginKey, role } = this.assertUserContext(user);

    const alreadyActiveForLogin =
      session.status === HelpChatSessionStatus.ACTIVE &&
      session.loginKey === loginKey;

    if (!alreadyActiveForLogin) {
      const currentActive = await this.sessionRepo.findOne({
        where: {
          userId,
          orgId,
          loginKey,
          status: HelpChatSessionStatus.ACTIVE,
          deletedAt: IsNull(),
        },
      });

      if (currentActive && currentActive.id !== session.id) {
        currentActive.status = HelpChatSessionStatus.ENDED;
        currentActive.endedAt = new Date();
        await this.sessionRepo.save(currentActive);
      }

      session.status = HelpChatSessionStatus.ACTIVE;
      session.loginKey = loginKey;
      session.endedAt = null;
      await this.sessionRepo.save(session);
    }

    const withMessages = await this.getSessionWithMessages(session.id, user);
    return {
      ...withMessages,
      starterPrompts: getStarterPromptsForRole(role),
      resumed: !alreadyActiveForLogin,
    };
  }

  /**
   * Owned session for the signed-in user+org (any status).
   * Used for read/history — not gated by login_key so past logins are visible.
   */
  private async getOwnedSession(sessionId: string, user: AuthTokenPayload) {
    this.assertFeatureEnabled();
    const { userId, orgId } = this.assertUserContext(user);

    const session = await this.sessionRepo.findOne({
      where: {
        id: sessionId,
        userId,
        orgId,
        deletedAt: IsNull(),
      },
    });

    if (!session) {
      throw new NotFoundException('Help chat session not found.');
    }

    return session;
  }

  /**
   * Active session for the current login — required for send / live-support.
   */
  private async getAccessibleSession(
    sessionId: string,
    user: AuthTokenPayload,
  ) {
    const session = await this.getOwnedSession(sessionId, user);
    const { loginKey } = this.assertUserContext(user);

    if (session.loginKey !== loginKey) {
      throw new NotFoundException('Help chat session not found.');
    }

    if (session.status !== HelpChatSessionStatus.ACTIVE) {
      throw new ForbiddenException(
        'This help chat session is no longer active.',
      );
    }

    return session;
  }

  private truncatePreview(content: string, maxLength = 120): string {
    const normalized = content.replace(/\s+/g, ' ').trim();
    if (normalized.length <= maxLength) {
      return normalized;
    }
    return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
  }

  /**
   * List this user's help-chat sessions in the current org (history).
   * Scoped to userId + orgId only — not login_key.
   */
  async listMySessions(user: AuthTokenPayload) {
    this.assertFeatureEnabled();
    const { userId, orgId } = this.assertUserContext(user);

    const sessions = await this.sessionRepo
      .createQueryBuilder('session')
      .where('session.user_id = :userId', { userId })
      .andWhere('session.org_id = :orgId', { orgId })
      .andWhere('session.deleted_at IS NULL')
      .andWhere('session.last_message_at IS NOT NULL')
      .orderBy('COALESCE(session.last_message_at, session.started_at)', 'DESC')
      .take(50)
      .getMany();

    if (sessions.length === 0) {
      return [];
    }

    const sessionIds = sessions.map((session) => session.id);
    const previewRows = await this.messageRepo
      .createQueryBuilder('msg')
      .select('msg.session_id', 'session_id')
      .addSelect('msg.content', 'content')
      .where('msg.session_id IN (:...sessionIds)', { sessionIds })
      .andWhere('msg.role = :role', { role: HelpChatMessageRole.USER })
      .andWhere(
        `msg.created_at = (
          SELECT MIN(first.created_at)
          FROM help_chat_messages first
          WHERE first.session_id = msg.session_id
            AND first.role = :role
        )`,
      )
      .getRawMany<{ session_id: string; content: string }>();

    const previewBySessionId = new Map(
      previewRows.map((row) => [row.session_id, row.content]),
    );

    return sessions.map((session) => {
      const rawPreview = previewBySessionId.get(session.id);
      return {
        sessionId: session.id,
        status: session.status,
        humanHandoffActive: Boolean(session.humanHandoffActive),
        supportTicketId: session.supportTicketId ?? null,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        lastMessageAt: session.lastMessageAt,
        preview: rawPreview ? this.truncatePreview(rawPreview) : null,
      };
    });
  }

  private async getRecentMessageHistory(
    sessionId: string,
    limit = HELP_CHAT_AGENT_MESSAGE_HISTORY_LIMIT,
  ): Promise<HelpChatAgentMessageHistoryItem[]> {
    const messages = await this.messageRepo.find({
      where: { sessionId },
      order: { createdAt: 'DESC' },
      take: limit,
    });

    return [...messages].reverse().map((message) => ({
      role: message.role.toLowerCase(),
      content: message.content,
    }));
  }

  async getSessionWithMessages(sessionId: string, user: AuthTokenPayload) {
    // Read path: any owned session (including ENDED / prior login_key).
    const session = await this.getOwnedSession(sessionId, user);
    const messages = await this.messageRepo.find({
      where: { sessionId: session.id },
      order: { createdAt: 'ASC' },
      relations: { authorUser: true },
    });

    const liveConversation =
      session.humanHandoffActive && session.supportTicketId
        ? await this.supportTicketsService.getRequesterConversation(
            session.supportTicketId,
            user,
          )
        : null;

    return {
      session,
      messages,
      liveConversation,
    };
  }

  private async switchToLiveSupport(
    session: HelpChatSession,
    ticketId: string,
  ): Promise<HelpChatSession> {
    session.humanHandoffActive = true;
    session.supportTicketId = ticketId;
    session.lastMessageAt = new Date();
    return this.sessionRepo.save(session);
  }

  /**
   * MED-BUG-39: if a still-open Help Chat ticket already exists for this
   * session (for example the agent created it but the request timed out
   * before the session was switched), hand the session off to that ticket
   * and return it. Returns null when there is nothing to reuse.
   */
  private async reuseOpenHelpChatTicket(
    session: HelpChatSession,
    user: AuthTokenPayload,
  ): Promise<HelpChatSession | null> {
    const existing =
      await this.supportTicketsService.findOpenHelpChatTicketForSession(
        session.id,
        user,
      );
    if (!existing) {
      return null;
    }
    this.logger.log(
      `Reusing open Help Chat ticket ${existing.id} for session ${session.id}`,
    );
    return this.switchToLiveSupport(session, existing.id);
  }

  /**
   * Escalate to live support: create a ticket and switch the session out of AI mode.
   * Further messages go to the support ticket conversation.
   */
  async requestLiveSupport(
    sessionId: string,
    dto: RequestLiveSupportDto,
    user: AuthTokenPayload,
  ) {
    const session = await this.getAccessibleSession(sessionId, user);
    const { userId } = this.assertUserContext(user);
    await this.assertRateLimit(userId);

    if (session.humanHandoffActive && session.supportTicketId) {
      const liveConversation =
        await this.supportTicketsService.getRequesterConversation(
          session.supportTicketId,
          user,
        );
      const messages = await this.messageRepo.find({
        where: { sessionId: session.id },
        order: { createdAt: 'ASC' },
      });
      return {
        session,
        messages,
        liveConversation,
        alreadyLive: true,
      };
    }

    const message = dto.message?.trim() || 'I need live support';

    // MED-BUG-39: an escalation that timed out may already have opened a
    // ticket for this session. Reuse it instead of creating a second one.
    const reused = await this.reuseOpenHelpChatTicket(session, user);
    if (reused) {
      const liveConversation =
        await this.supportTicketsService.getRequesterConversation(
          reused.supportTicketId as string,
          user,
        );
      const messages = await this.messageRepo.find({
        where: { sessionId: reused.id },
        order: { createdAt: 'ASC' },
      });
      return {
        session: reused,
        messages,
        liveConversation,
        alreadyLive: true,
      };
    }

    const sendResult = await this.sendAiMessage(
      session,
      { message, escalate: true },
      user,
    );

    if (!sendResult.assistantMessage.supportTicketId) {
      throw new BadRequestException(
        'Unable to connect you to live support right now. Please try again or describe your issue in chat.',
      );
    }

    const updated = await this.switchToLiveSupport(
      session,
      sendResult.assistantMessage.supportTicketId,
    );

    const liveConversation =
      await this.supportTicketsService.getRequesterConversation(
        sendResult.assistantMessage.supportTicketId,
        user,
      );

    const messages = await this.messageRepo.find({
      where: { sessionId: updated.id },
      order: { createdAt: 'ASC' },
    });

    return {
      session: updated,
      messages,
      liveConversation,
      userMessage: sendResult.userMessage,
      assistantMessage: sendResult.assistantMessage,
      alreadyLive: false,
    };
  }

  async sendMessage(
    sessionId: string,
    dto: SendHelpChatMessageDto,
    user: AuthTokenPayload,
  ) {
    const session = await this.getAccessibleSession(sessionId, user);
    const { userId } = this.assertUserContext(user);
    await this.assertRateLimit(userId);

    if (session.humanHandoffActive && session.supportTicketId) {
      return this.sendLiveSupportMessage(session, dto.message.trim(), user);
    }

    if (dto.escalate) {
      // MED-BUG-39: a retried escalation joins the ticket a timed-out
      // request already opened for this session.
      const reused = await this.reuseOpenHelpChatTicket(session, user);
      if (reused) {
        return this.sendLiveSupportMessage(reused, dto.message.trim(), user);
      }
    }

    const result = await this.sendAiMessage(session, dto, user);

    // If the AI escalated during normal chat, hand off to live support.
    if (result.assistantMessage.supportTicketId) {
      const updated = await this.switchToLiveSupport(
        session,
        result.assistantMessage.supportTicketId,
      );
      session.humanHandoffActive = updated.humanHandoffActive;
      session.supportTicketId = updated.supportTicketId;
    }

    return {
      ...result,
      humanHandoffActive: session.humanHandoffActive,
      supportTicketId: session.supportTicketId,
      liveMessage: null,
    };
  }

  private async sendLiveSupportMessage(
    session: HelpChatSession,
    body: string,
    user: AuthTokenPayload,
  ) {
    if (!session.supportTicketId) {
      throw new BadRequestException('Live support ticket is missing.');
    }

    const { userId } = this.assertUserContext(user);

    const userMessage = await this.messageRepo.save(
      this.messageRepo.create({
        sessionId: session.id,
        role: HelpChatMessageRole.USER,
        content: body,
        authorUserId: userId,
        grounded: true,
      }),
    );

    const liveMessage = await this.supportTicketsService.addRequesterReply(
      session.supportTicketId,
      user,
      body,
    );

    session.lastMessageAt = new Date();
    await this.sessionRepo.save(session);

    return {
      humanHandoffActive: session.humanHandoffActive,
      supportTicketId: session.supportTicketId,
      liveMessage,
      userMessage,
      assistantMessage: null,
    };
  }

  /**
   * Router priority (issue #509): support issues → SupportAgent, live data
   * queries → local read-only ActionAgent, everything else → KnowledgeAgent
   * (the external agent escalates unresolved knowledge questions to support).
   */
  private async resolveAgentResponse(
    session: HelpChatSession,
    dto: Pick<SendHelpChatMessageDto, 'message' | 'confirm' | 'escalate'>,
    caller: { userId: string; orgId: string; role: string },
    messageHistory: HelpChatAgentMessageHistoryItem[],
  ): Promise<HelpChatAgentResponse> {
    const message = dto.message.trim();
    const decision = this.agentRouter.route(message, {
      escalate: dto.escalate,
      confirm: dto.confirm,
    });

    if (decision.route === AgentRoute.ACTION) {
      const reply = await this.actionAgent.handle(decision.invocation, {
        orgId: caller.orgId,
        userId: caller.userId,
        sessionId: session.id,
      });
      return {
        agent: reply.agent,
        answer: reply.answer,
        escalated: false,
        supportTicket: null,
        requiresConfirmation: false,
        sessionId: session.id,
        providerRequestId: null,
        grounded: reply.grounded,
        fallbackReason: reply.fallbackReason,
        toolsUsed: reply.toolsUsed.length > 0 ? reply.toolsUsed : null,
      };
    }

    // SUPPORT and KNOWLEDGE both go to the external agent service, which hosts
    // SupportAgent and KnowledgeAgent and routes between them itself; only an
    // explicit user request sets escalate (that is what opens a ticket).
    return this.agentClient.ask({
      message,
      sessionId: session.id,
      userRole: caller.role,
      orgId: caller.orgId,
      userId: caller.userId,
      confirm: dto.confirm ?? false,
      escalate: dto.escalate ?? false,
      messageHistory,
    });
  }

  private async sendAiMessage(
    session: HelpChatSession,
    dto: Pick<SendHelpChatMessageDto, 'message' | 'confirm' | 'escalate'>,
    user: AuthTokenPayload,
  ) {
    const { userId, orgId, role } = this.assertUserContext(user);

    const messageHistory = await this.getRecentMessageHistory(session.id);

    const userMessage = this.messageRepo.create({
      sessionId: session.id,
      role: HelpChatMessageRole.USER,
      content: dto.message.trim(),
      grounded: true,
    });
    await this.messageRepo.save(userMessage);

    const agentResponse = await this.resolveAgentResponse(
      session,
      dto,
      { userId, orgId, role },
      messageHistory,
    );

    const assistantMessage = this.messageRepo.create({
      sessionId: session.id,
      role: HelpChatMessageRole.ASSISTANT,
      content: agentResponse.answer,
      grounded: agentResponse.grounded,
      fallbackReason: agentResponse.fallbackReason,
      providerRequestId: agentResponse.providerRequestId,
      agentName: agentResponse.agent,
      requiresConfirmation: agentResponse.requiresConfirmation,
      toolsUsed: agentResponse.toolsUsed,
      escalated: agentResponse.escalated,
      supportTicketId: agentResponse.supportTicket?.localId ?? null,
      supportTicketNumber: agentResponse.supportTicket?.ticketNumber ?? null,
    });
    const savedAssistant = await this.messageRepo.save(assistantMessage);

    if (agentResponse.supportTicket) {
      try {
        const notified =
          await this.supportTicketsService.notifyHelpChatTicketCreated(
            agentResponse.supportTicket.localId,
            user,
          );
        if (!notified) {
          this.logger.warn(
            `Skipped Help Chat ticket notification for unverified ticket ${agentResponse.supportTicket.localId}`,
          );
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown notification error';
        this.logger.warn(
          `Help Chat ticket ${agentResponse.supportTicket.localId} was created but notification failed: ${message}`,
        );
      }
    }

    session.lastMessageAt = new Date();
    await this.sessionRepo.save(session);

    return {
      userMessage,
      assistantMessage: savedAssistant,
    };
  }
}
