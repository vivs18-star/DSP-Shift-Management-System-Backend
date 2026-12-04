import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActionItem } from './entities/action-item.entity';
import { ActionItemStatusHistory } from './entities/action-item-status-history.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Workflow } from '@modules/workflow/entities/workflow.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { ActivityLogModule } from '@modules/activity-logs/activity-logs.module';
import { TranslationModule } from '@shared/translation/translation.module';
import { GeofenceNotificationsModule } from '@modules/geofence-notifications/geofence-notifications.module';
import { ActionItemService } from './action-item.service';
import { ActionItemController } from './action-item.controller';
import { CarePlanRenewalService } from './care-plan-renewal.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ActionItem,
      ActionItemStatusHistory,
      Visit,
      Patient,
      User,
      OrgUser,
      Role,
      RolePermission,
      Organization,
      Workflow,
    ]),
    NotificationModule,
    ActivityLogModule,
    TranslationModule,
    GeofenceNotificationsModule,
  ],
  providers: [ActionItemService, CarePlanRenewalService],
  controllers: [ActionItemController],
  exports: [ActionItemService],
})
export class ActionItemModule {}
