import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesModule } from '@modules/files/files.module';
import { Group } from '@modules/group/entities/group.entity';
import { HelpChatMessage } from '@modules/help-chat/entities/help-chat-message.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketAttachment } from './entities/support-ticket-attachment.entity';
import { SupportTicketEvent } from './entities/support-ticket-event.entity';
import { SupportTicketInternalNote } from './entities/support-ticket-internal-note.entity';
import { SupportTicketMessage } from './entities/support-ticket-message.entity';
import { SupportTicketNumberCounter } from './entities/support-ticket-number-counter.entity';
import { SupportTicketsController } from './support-tickets.controller';
import { AccountDeletionController } from './account-deletion.controller';
import { SupportTicketGitHubService } from './support-ticket-github.service';
import { SupportTicketNotificationService } from './support-ticket-notification.service';
import { SupportTicketsService } from './support-tickets.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SupportTicket,
      SupportTicketMessage,
      SupportTicketInternalNote,
      SupportTicketAttachment,
      SupportTicketEvent,
      SupportTicketNumberCounter,
      HelpChatMessage,
      User,
      RolePermission,
      Group,
    ]),
    FilesModule,
    MailModule,
    NotificationModule,
  ],
  controllers: [SupportTicketsController, AccountDeletionController],
  providers: [
    SupportTicketsService,
    SupportTicketNotificationService,
    SupportTicketGitHubService,
  ],
  exports: [SupportTicketsService],
})
export class SupportTicketsModule {}
