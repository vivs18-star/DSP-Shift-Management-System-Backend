import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShiftIncident } from './entities/shift-incident.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { IncidentKeywordModule } from '@modules/incident-keyword/incident-keyword.module';
import { ShiftIncidentService } from './shift-incident.service';
import { ShiftIncidentController } from './shift-incident.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ShiftIncident,
      Visit,
      Patient,
      User,
      RolePermission,
    ]),
    ActionItemModule,
    IncidentKeywordModule,
  ],
  providers: [ShiftIncidentService],
  controllers: [ShiftIncidentController],
  exports: [ShiftIncidentService],
})
export class ShiftIncidentModule {}
