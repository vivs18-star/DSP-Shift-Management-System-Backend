import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '@modules/audit-logs/audit-logs.module';
import { NotificationModule } from '@modules/notification/notification.module';
import { ShiftCarePlanModule } from '@modules/shift-care-plan/shift-care-plan.module';
import { VisitModule } from '@modules/visit/visit.module';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { EmailAlertHardCodedConfig } from '@modules/notification/email-alert/entities/email-alert-hard-coded-config.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { TimeCardAdjustmentRequest } from './entities/time-card-adjustment-request.entity';
import { TimeCardAdjustmentController } from './time-card-adjustment.controller';
import { TimeCardAdjustmentService } from './time-card-adjustment.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TimeCardAdjustmentRequest,
      Visit,
      User,
      EmailAlertHardCodedConfig,
      RolePermission,
    ]),
    NotificationModule,
    VisitModule,
    ShiftCarePlanModule,
    AuditLogsModule,
    ActionItemModule,
  ],
  controllers: [TimeCardAdjustmentController],
  providers: [TimeCardAdjustmentService],
  exports: [TimeCardAdjustmentService],
})
export class TimeCardAdjustmentModule {}
