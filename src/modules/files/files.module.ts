import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { TrainingContent } from '@modules/training-hub/entities/training-content.entity';
import { FileRecord } from './entities/file-record.entity';
import { DirectUploadService } from './direct-upload.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FileRecord,
      CareCoordinator,
      CareCoordinatorPatient,
      CaregiverPatient,
      Patient,
      User,
      OrgUser,
      Organization,
      RolePermission,
      ClientFileType,
      Visit,
      TrainingContent,
    ]),
  ],
  controllers: [FilesController],
  providers: [FilesService, DirectUploadService],
  exports: [FilesService],
})
export class FilesModule {}
