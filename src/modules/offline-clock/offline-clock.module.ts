import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { OfflineClockEvent } from './entities/offline-clock-event.entity';
import { OfflineClockService } from './offline-clock.service';
import { OfflineClockController } from './offline-clock.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OfflineClockEvent,
      Visit,
      Patient,
      CaregiverPatient,
      User,
      RolePermission,
    ]),
  ],
  providers: [OfflineClockService],
  controllers: [OfflineClockController],
  exports: [OfflineClockService],
})
export class OfflineClockModule {}
