import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from './entities/care-coordinator.entity';
import { CareCoordinatorPatient } from './entities/care-coordinator-patient.entity';
import { CareCoordinatorController } from './care-coordinator.controller';
import { CareCoordinatorService } from './care-coordinator.service';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { FilesModule } from '@modules/files/files.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CareCoordinator,
      CareCoordinatorPatient,
      Patient,
      User,
      RolePermission,
    ]),
    FilesModule,
  ],
  controllers: [CareCoordinatorController],
  providers: [CareCoordinatorService],
  exports: [CareCoordinatorService],
})
export class CareCoordinatorModule {}
