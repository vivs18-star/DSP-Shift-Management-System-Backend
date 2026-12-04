import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ReportFolder } from './entities/report-folder.entity';
import { SavedReport } from './entities/saved-report.entity';
import { SavedReportShare } from './entities/saved-report-share.entity';
import { SavedReportsController } from './saved-reports.controller';
import { SavedReportsService } from './saved-reports.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReportFolder,
      SavedReport,
      SavedReportShare,
      RolePermission,
      Visit,
      ShiftCarePlanItem,
      CareCoordinator,
      CareCoordinatorPatient,
      Role,
      User,
      Patient,
    ]),
  ],
  controllers: [SavedReportsController],
  providers: [SavedReportsService],
  exports: [SavedReportsService],
})
export class SavedReportsModule {}
