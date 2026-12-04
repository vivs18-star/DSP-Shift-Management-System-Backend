import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationModule } from '@modules/notification/notification.module';
import { PatientModule } from '@modules/patient/patient.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { RemainingHoursAlertDeliveryLog } from './entities/remaining-hours-alert-delivery-log.entity';
import { RemainingHoursAlertSetting } from './entities/remaining-hours-alert-setting.entity';
import { RemainingHoursAlertsController } from './remaining-hours-alerts.controller';
import { RemainingHoursAlertsService } from './remaining-hours-alerts.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RemainingHoursAlertSetting,
      RemainingHoursAlertDeliveryLog,
      Patient,
      User,
      RolePermission,
    ]),
    PatientModule,
    NotificationModule,
  ],
  controllers: [RemainingHoursAlertsController],
  providers: [RemainingHoursAlertsService],
  exports: [RemainingHoursAlertsService],
})
export class RemainingHoursAlertsModule {}
