import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { EmergencyPlanModule } from '@modules/emergency-plan/emergency-plan.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { ShiftEmergencyReport } from './entities/shift-emergency-report.entity';
import { ShiftEmergencyReportController } from './shift-emergency-report.controller';
import { ShiftEmergencyReportService } from './shift-emergency-report.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ShiftEmergencyReport,
      Visit,
      Patient,
      User,
      Role,
      RolePermission,
    ]),
    EmergencyPlanModule,
    ActionItemModule,
    AiAssistModule,
  ],
  providers: [ShiftEmergencyReportService],
  controllers: [ShiftEmergencyReportController],
  exports: [ShiftEmergencyReportService],
})
export class ShiftEmergencyReportModule {}
