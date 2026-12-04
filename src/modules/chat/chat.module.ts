import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationModule } from '@modules/notification/notification.module';
import { ChatThread } from './entities/chat-thread.entity';
import { ChatThreadParticipant } from './entities/chat-thread-participant.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatMessageAttachment } from './entities/chat-message-attachment.entity';
import { ChatThreadTag } from './entities/chat-thread-tag.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { ChatController } from './chat.controller';
import { ChatThreadService } from './services/chat-thread.service';
import { ChatAccessService } from './services/chat-access.service';
import { TranslationModule } from '@shared/translation/translation.module';

@Module({
  imports: [
    NotificationModule,
    TranslationModule,
    TypeOrmModule.forFeature([
      ChatThread,
      ChatThreadParticipant,
      ChatMessage,
      ChatMessageAttachment,
      ChatThreadTag,
      Patient,
      User,
      OrgUser,
      RolePermission,
      CaregiverPatient,
      ResponsiblePartyPatient,
      CareCoordinator,
      CareCoordinatorPatient,
    ]),
  ],
  controllers: [ChatController],
  providers: [ChatThreadService, ChatAccessService],
  exports: [ChatThreadService],
})
export class ChatModule {}
