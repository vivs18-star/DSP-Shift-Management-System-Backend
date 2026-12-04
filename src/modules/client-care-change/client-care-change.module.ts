import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientCareChangeEvent } from './entities/client-care-change-event.entity';
import { ClientCareChangeAcknowledgement } from './entities/client-care-change-acknowledgement.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { ClientCareChangeService } from './client-care-change.service';
import {
  ClientCareChangeAdminController,
  ClientCareChangeController,
  ClientCareChangeEventController,
} from './client-care-change.controller';

@Module({
  imports: [
    NotificationModule,
    TypeOrmModule.forFeature([
      ClientCareChangeEvent,
      ClientCareChangeAcknowledgement,
      CaregiverPatient,
      Patient,
      Visit,
      User,
      RolePermission,
    ]),
  ],
  providers: [ClientCareChangeService],
  controllers: [
    ClientCareChangeController,
    ClientCareChangeAdminController,
    ClientCareChangeEventController,
  ],
  exports: [ClientCareChangeService],
})
export class ClientCareChangeModule {}
