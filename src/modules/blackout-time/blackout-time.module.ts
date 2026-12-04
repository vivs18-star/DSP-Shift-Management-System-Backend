import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { BlackoutExceptionRequest } from './entities/blackout-exception-request.entity';
import { BlackoutTime } from './entities/blackout-time.entity';
import { BlackoutTimeController } from './blackout-time.controller';
import { BlackoutTimeService } from './blackout-time.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      BlackoutTime,
      BlackoutExceptionRequest,
      Patient,
      User,
      ActionItem,
      RolePermission,
    ]),
    NotificationModule,
    MailModule,
  ],
  controllers: [BlackoutTimeController],
  providers: [BlackoutTimeService],
  exports: [BlackoutTimeService],
})
export class BlackoutTimeModule {}
