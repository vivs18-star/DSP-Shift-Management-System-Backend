import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Workflow } from './entities/workflow.entity';
import { WorkflowStep } from './entities/workflow-step.entity';
import { WorkflowConnection } from './entities/workflow-connection.entity';
import { WorkflowLog } from './entities/workflow-log.entity';
import { WorkflowScheduledJob } from './entities/workflow-scheduled-job.entity';
import { WorkflowNotificationDeliveryLog } from './entities/workflow-notification-delivery-log.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { NotificationTemplate } from '@modules/notification/notification-template/entities/notification-template.entity';
import { NotificationTemplateAvailability } from '@modules/notification/notification-template/entities/notification-template-availability.entity';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { FormTemplateVersion } from '@modules/form-template/entities/form-template-version.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { TagAssignment } from '@modules/tags/entities/tag-assignment.entity';
import { MailModule } from '@shared/mail/mail.module';
import { ChatModule } from '@modules/chat/chat.module';
import { WorkflowService } from './workflow.service';
import { WorkflowEngineService } from './workflow-engine.service';
import { WorkflowSchedulerService } from './workflow-scheduler.service';
import { WorkflowController } from './workflow.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Workflow,
      WorkflowStep,
      WorkflowConnection,
      WorkflowLog,
      WorkflowScheduledJob,
      WorkflowNotificationDeliveryLog,
      ActionItem,
      Visit,
      User,
      Patient,
      CareCoordinator,
      Group,
      GroupMember,
      OrgUser,
      RolePermission,
      CaregiverPatient,
      CareCoordinatorPatient,
      NotificationTemplate,
      NotificationTemplateAvailability,
      FormTemplate,
      FormTemplateVersion,
      FormSubmission,
      TagAssignment,
    ]),
    NotificationModule,
    MailModule,
    ChatModule,
  ],
  controllers: [WorkflowController],
  providers: [WorkflowService, WorkflowEngineService, WorkflowSchedulerService],
  exports: [WorkflowEngineService],
})
export class WorkflowModule {}
