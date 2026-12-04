import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthSessionModule } from '@modules/auth/auth-session.module';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { EmergencyPlanModule } from '@modules/emergency-plan/emergency-plan.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { OfflineCacheController } from './offline-cache.controller';
import { OfflineCacheService } from './offline-cache.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Patient,
      CaregiverPatient,
      User,
      Role,
      RolePermission,
    ]),
    EmergencyPlanModule,
    AuthSessionModule,
  ],
  controllers: [OfflineCacheController],
  providers: [OfflineCacheService],
  exports: [OfflineCacheService],
})
export class OfflineCacheModule {}
