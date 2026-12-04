import { Module } from '@nestjs/common';
import { NotificationController } from './notification.controller';
import { NotificationGateway } from './notification.gateway';
import { NotificationService } from './notification.service';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { IJwtOptions } from '@common/types';
import { jwtConfig } from '@config/jwt.config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entity/notification.entity';
import { UserNotificationPreference } from './entity/user-notification-preference.entity';
import { EmailAlertController } from './email-alert/email-alert.controller';
import { EmailAlertService } from './email-alert/email-alert.service';
import { EmailAlertConfig } from './email-alert/entities/email-alert-config.entity';
import { EmailAlertHardCodedConfig } from './email-alert/entities/email-alert-hard-coded-config.entity';
import { EmailAlertHardCodedDeliveryLog } from './email-alert/entities/email-alert-hard-coded-delivery-log.entity';
import { EmailAlertDeliveryLog } from './email-alert/entities/email-alert-delivery-log.entity';
import { NotificationTemplateController } from './notification-template/notification-template.controller';
import { NotificationTemplateService } from './notification-template/notification-template.service';
import { NotificationTemplate } from './notification-template/entities/notification-template.entity';
import { NotificationTemplateAvailability } from './notification-template/entities/notification-template-availability.entity';
import { NotificationPreferenceService } from './notification-preference.service';
import { User } from '@modules/user/entities/user.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { TagAssignment } from '@modules/tags/entities/tag-assignment.entity';
import { Tag } from '@modules/tags/entities/tag.entity';
import { WorkflowStep } from '@modules/workflow/entities/workflow-step.entity';
import { TranslationModule } from '@shared/translation/translation.module';
import { MailModule } from '@shared/mail/mail.module';
import { Patient } from '@modules/patient/entities/patient.entity';

@Module({
  controllers: [
    NotificationController,
    EmailAlertController,
    NotificationTemplateController,
  ],
  providers: [
    NotificationService,
    NotificationGateway,
    EmailAlertService,
    NotificationTemplateService,
    NotificationPreferenceService,
  ],
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const opts = configService.get<IJwtOptions>('jwt');
        return {
          ...jwtConfig(opts),
        };
      },
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature([
      Notification,
      UserNotificationPreference,
      EmailAlertConfig,
      EmailAlertHardCodedConfig,
      EmailAlertHardCodedDeliveryLog,
      EmailAlertDeliveryLog,
      NotificationTemplate,
      NotificationTemplateAvailability,
      User,
      Role,
      RolePermission,
      OrgUser,
      Tag,
      TagAssignment,
      WorkflowStep,
      Patient,
    ]),
    MailModule,
    TranslationModule,
  ],
  exports: [
    NotificationService,
    NotificationGateway,
    EmailAlertService,
    NotificationTemplateService,
    NotificationPreferenceService,
  ],
})
export class NotificationModule {}
