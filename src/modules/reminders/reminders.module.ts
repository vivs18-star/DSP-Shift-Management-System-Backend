import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ClientReminderAssignment } from './entities/client-reminder-assignment.entity';
import { ReminderAcknowledgement } from './entities/reminder-acknowledgement.entity';
import { Reminder } from './entities/reminder.entity';
import { RemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Reminder,
      ClientReminderAssignment,
      ReminderAcknowledgement,
      Patient,
      Visit,
      CaregiverPatient,
      RolePermission,
      User,
    ]),
  ],
  controllers: [RemindersController],
  providers: [RemindersService],
  exports: [RemindersService],
})
export class RemindersModule {}
