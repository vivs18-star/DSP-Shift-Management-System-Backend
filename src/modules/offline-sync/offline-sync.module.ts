import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftIncidentModule } from '@modules/shift-incident/shift-incident.module';
import { User } from '@modules/user/entities/user.entity';
import { VisitModule } from '@modules/visit/visit.module';
import { OfflineSyncActionEvent } from './entities/offline-sync-action-event.entity';
import { OfflineSyncAction } from './entities/offline-sync-action.entity';
import { OfflineSyncApplier } from './offline-sync.applier';
import { OfflineSyncController } from './offline-sync.controller';
import { OfflineSyncService } from './offline-sync.service';

/**
 * Offline support for the DSP app: the read-only offline bundle of assigned
 * clients, (RG-MOB-10) the batched flush of the device's offline break /
 * incident queue, and (RG-MOB-11) the encrypted, audited queue of offline
 * clock, break and incident actions.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      OfflineSyncAction,
      OfflineSyncActionEvent,
      CaregiverPatient,
      Patient,
      EmergencyPlan,
      User,
      Role,
      RolePermission,
    ]),
    VisitModule,
    ShiftIncidentModule,
  ],
  controllers: [OfflineSyncController],
  providers: [OfflineSyncService, OfflineSyncApplier],
  exports: [OfflineSyncService],
})
export class OfflineSyncModule {}
