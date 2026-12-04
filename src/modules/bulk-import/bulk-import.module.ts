import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CareCoordinatorModule } from '@modules/care-coordinator/care-coordinator.module';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { FilesModule } from '@modules/files/files.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { PatientModule } from '@modules/patient/patient.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { UserModule } from '@modules/user/user.module';
import { BulkImportController } from './bulk-import.controller';
import { BulkImportService } from './bulk-import.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Patient, CareCoordinator, RolePermission]),
    UserModule,
    CareCoordinatorModule,
    PatientModule,
    FilesModule,
  ],
  controllers: [BulkImportController],
  providers: [BulkImportService],
})
export class BulkImportModule {}
