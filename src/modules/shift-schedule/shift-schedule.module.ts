import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { DspAvailabilityModule } from '@modules/dsp-availability/dsp-availability.module';
import { ShiftScheduleController } from './shift-schedule.controller';
import { ShiftScheduleCronService } from './shift-schedule-cron.service';
import { ShiftScheduleMaterializerService } from './shift-schedule-materializer.service';
import { ShiftScheduleService } from './shift-schedule.service';
import { ShiftSchedule } from './entities/shift-schedule.entity';
import { ShiftScheduleSlot } from './entities/shift-schedule-slot.entity';
import { ShiftScheduleException } from './entities/shift-schedule-exception.entity';

@Module({
  imports: [
    DspAvailabilityModule,
    TypeOrmModule.forFeature([
      ShiftSchedule,
      ShiftScheduleSlot,
      ShiftScheduleException,
      Patient,
      CaregiverPatient,
      Visit,
      User,
      RolePermission,
    ]),
  ],
  controllers: [ShiftScheduleController],
  providers: [
    ShiftScheduleService,
    ShiftScheduleMaterializerService,
    ShiftScheduleCronService,
  ],
  exports: [ShiftScheduleService, ShiftScheduleMaterializerService],
})
export class ShiftScheduleModule {}
