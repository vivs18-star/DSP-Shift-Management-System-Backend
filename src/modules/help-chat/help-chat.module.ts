import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HelpChatSession } from './entities/help-chat-session.entity';
import { HelpChatMessage } from './entities/help-chat-message.entity';
import { HelpChatService } from './help-chat.service';
import { HelpChatController } from './help-chat.controller';
import { SupportTicketsModule } from '@modules/support-tickets/support-tickets.module';
import { AgentRouter } from './action-agent/agent-router';
import { ActionAgent } from './action-agent/action-agent';
import { ActionRepository } from './action-agent/action.repository';
import {
  ACTION_TOOL_PROVIDERS,
  ToolRegistry,
} from './action-agent/tool-registry';

@Module({
  imports: [
    TypeOrmModule.forFeature([HelpChatSession, HelpChatMessage]),
    SupportTicketsModule,
  ],
  controllers: [HelpChatController],
  providers: [
    HelpChatService,
    AgentRouter,
    ActionAgent,
    ActionRepository,
    ToolRegistry,
    ...ACTION_TOOL_PROVIDERS,
  ],
  exports: [HelpChatService],
})
export class HelpChatModule {}
