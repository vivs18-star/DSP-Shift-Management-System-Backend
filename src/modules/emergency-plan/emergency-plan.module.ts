import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { EmergencyPlan } from './entities/emergency-plan.entity';
import { EmergencyPlanController } from './emergency-plan.controller';
import { EmergencyPlanService } from './emergency-plan.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmergencyPlan,
      Patient,
      FormSubmission,
      FileRecord,
      User,
      Role,
      RolePermission,
    ]),
  ],
  controllers: [EmergencyPlanController],
  providers: [EmergencyPlanService],
  exports: [EmergencyPlanService],
})
export class EmergencyPlanModule {}
