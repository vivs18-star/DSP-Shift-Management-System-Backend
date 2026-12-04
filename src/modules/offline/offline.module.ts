import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { OfflineController } from './offline.controller';
import { OfflineService } from './offline.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      RolePermission,
      CaregiverPatient,
      ResponsiblePartyPatient,
      Patient,
      EmergencyPlan,
    ]),
  ],
  controllers: [OfflineController],
  providers: [OfflineService],
})
export class OfflineModule {}
