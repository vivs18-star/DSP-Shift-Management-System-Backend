import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import { HelpChatService } from './help-chat.service';
import { SendHelpChatMessageDto } from './dto/send-help-chat-message.dto';
import { RequestLiveSupportDto } from './dto/request-live-support.dto';
import { HelpChatMessage } from './entities/help-chat-message.entity';
import { HelpChatSession } from './entities/help-chat-session.entity';

@ApiTags('Help Chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('help-chat')
export class HelpChatController {
  constructor(private readonly helpChatService: HelpChatService) {}

  private mapMessage(message: HelpChatMessage) {
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      authorUserId: message.authorUserId ?? null,
      agentName: message.agentName,
      requiresConfirmation: message.requiresConfirmation,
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
    };
  }

  private mapSessionMeta(
    session: HelpChatSession,
    liveConversation?: {
      ticket: { localId: string; ticketNumber: string };
      messages: unknown[];
    } | null,
  ) {
    return {
      sessionId: session.id,
      status: session.status,
      humanHandoffActive: Boolean(session.humanHandoffActive),
      supportTicketId: session.supportTicketId ?? null,
      supportTicket: liveConversation?.ticket ?? null,
      liveMessages: liveConversation?.messages ?? [],
    };
  }

  @ApiOperation({ summary: 'Get help chat feature status' })
  @Get('status')
  getStatus() {
    return successResponse(
      { enabled: this.helpChatService.isFeatureEnabled() },
      'Help chat status',
    );
  }

  @ApiOperation({
    summary: 'Create or reuse active help chat session for login',
  })
  @Post('sessions')
  createSession(@User() user: AuthTokenPayload) {
    return this.helpChatService.getOrCreateActiveSession(user).then((result) =>
      successResponse(
        {
          sessionId: result.session.id,
          status: result.session.status,
          humanHandoffActive: Boolean(result.session.humanHandoffActive),
          supportTicketId: result.session.supportTicketId ?? null,
          starterPrompts: result.starterPrompts,
          created: result.created,
        },
        result.created
          ? 'Help chat session created'
          : 'Help chat session reused',
      ),
    );
  }

  @ApiOperation({ summary: 'End active help chat session on logout or close' })
  @Post('sessions/end')
  endSession(@User() user: AuthTokenPayload) {
    return this.helpChatService
      .endActiveSession(user)
      .then((result) => successResponse(result, 'Help chat session ended'));
  }

  @ApiOperation({
    summary: 'List my previous help chat sessions (user + org scoped)',
  })
  @Get('sessions')
  listSessions(@User() user: AuthTokenPayload) {
    return this.helpChatService
      .listMySessions(user)
      .then((sessions) =>
        successResponse(sessions, 'Help chat sessions listed'),
      );
  }

  @ApiOperation({
    summary:
      'Resume a previous help chat session as the active continuable chat',
  })
  @Post('sessions/:id/resume')
  resumeSession(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.helpChatService.resumeSession(id, user).then((result) =>
      successResponse(
        {
          ...this.mapSessionMeta(result.session, result.liveConversation),
          starterPrompts: result.starterPrompts,
          resumed: result.resumed,
          messages: result.messages.map((message) => this.mapMessage(message)),
        },
        result.resumed
          ? 'Help chat session resumed'
          : 'Help chat session already active',
      ),
    );
  }

  @ApiOperation({ summary: 'Get help chat session history (active or ended)' })
  @Get('sessions/:id')
  getSession(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.helpChatService
      .getSessionWithMessages(id, user)
      .then((result) =>
        successResponse(
          {
            ...this.mapSessionMeta(result.session, result.liveConversation),
            messages: result.messages.map((message) =>
              this.mapMessage(message),
            ),
          },
          'Help chat session fetched',
        ),
      );
  }

  @ApiOperation({
    summary:
      'Request live support — creates a ticket and switches to staff conversation',
  })
  @Post('sessions/:id/live-support')
  requestLiveSupport(
    @Param('id') id: string,
    @Body() dto: RequestLiveSupportDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.helpChatService
      .requestLiveSupport(id, dto, user)
      .then((result) =>
        successResponse(
          {
            ...this.mapSessionMeta(result.session, result.liveConversation),
            alreadyLive: result.alreadyLive,
            messages: result.messages.map((message) =>
              this.mapMessage(message),
            ),
            userMessage: result.userMessage
              ? this.mapMessage(result.userMessage)
              : null,
            assistantMessage: result.assistantMessage
              ? this.mapMessage(result.assistantMessage)
              : null,
          },
          result.alreadyLive
            ? 'Already connected to live support'
            : 'Connected to live support',
        ),
      );
  }

  @ApiOperation({
    summary:
      'Send help chat message (AI answer, or live ticket reply after handoff)',
  })
  @Post('sessions/:id/messages')
  sendMessage(
    @Param('id') id: string,
    @Body() dto: SendHelpChatMessageDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.helpChatService.sendMessage(id, dto, user).then((result) => {
      if (result.liveMessage) {
        return successResponse(
          {
            humanHandoffActive: result.humanHandoffActive,
            supportTicketId: result.supportTicketId,
            liveMessage: result.liveMessage,
            userMessage: null,
            assistantMessage: null,
          },
          'Live support message sent',
        );
      }

      return successResponse(
        {
          humanHandoffActive: result.humanHandoffActive,
          supportTicketId: result.supportTicketId,
          liveMessage: null,
          userMessage: {
            id: result.userMessage.id,
            role: result.userMessage.role,
            content: result.userMessage.content,
            createdAt: result.userMessage.createdAt,
          },
          assistantMessage: {
            id: result.assistantMessage.id,
            role: result.assistantMessage.role,
            content: result.assistantMessage.content,
            agentName: result.assistantMessage.agentName,
            requiresConfirmation: result.assistantMessage.requiresConfirmation,
            grounded: result.assistantMessage.grounded,
            toolsUsed: result.assistantMessage.toolsUsed,
            escalated: result.assistantMessage.escalated,
            supportTicket:
              result.assistantMessage.supportTicketId &&
              result.assistantMessage.supportTicketNumber
                ? {
                    localId: result.assistantMessage.supportTicketId,
                    ticketNumber: result.assistantMessage.supportTicketNumber,
                  }
                : null,
            createdAt: result.assistantMessage.createdAt,
          },
        },
        'Help chat message sent',
      );
    });
  }
}
