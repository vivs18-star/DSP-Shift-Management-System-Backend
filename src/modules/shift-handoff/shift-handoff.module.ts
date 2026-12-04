import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { ShiftEvidence } from '@modules/shift-evidence/entities/shift-evidence.entity';
import { User } from '@modules/user/entities/user.entity';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftHandoffService } from './shift-handoff.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Visit,
      Patient,
      ShiftCarePlanItem,
      ShiftEvidence,
      VisitTrackingLog,
      User,
      RolePermission,
    ]),
  ],
  providers: [ShiftHandoffService],
  exports: [ShiftHandoffService],
})
export class ShiftHandoffModule {}
