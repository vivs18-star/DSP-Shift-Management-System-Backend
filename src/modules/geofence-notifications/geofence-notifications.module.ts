import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { GeofenceNotificationDeliveryLog } from './entities/geofence-notification-delivery-log.entity';
import { GeofenceNotificationSetting } from './entities/geofence-notification-setting.entity';
import { GeofenceNotificationsController } from './geofence-notifications.controller';
import { GeofenceNotificationsService } from './geofence-notifications.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      GeofenceNotificationSetting,
      GeofenceNotificationDeliveryLog,
      User,
      GroupMember,
      RolePermission,
    ]),
    MailModule,
    NotificationModule,
  ],
  controllers: [GeofenceNotificationsController],
  providers: [GeofenceNotificationsService],
  exports: [GeofenceNotificationsService],
})
export class GeofenceNotificationsModule {}
