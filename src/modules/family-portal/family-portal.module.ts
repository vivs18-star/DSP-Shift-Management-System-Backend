import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicketsModule } from '@modules/support-tickets/support-tickets.module';
import { PatientModule } from '@modules/patient/patient.module';
import { User } from '@modules/user/entities/user.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { FamilyPortalController } from './family-portal.controller';
import { FamilyPortalService } from './family-portal.service';
import { FamilyShiftFreeformNote } from './entities/family-shift-freeform-note.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CaregiverPatient,
      ResponsiblePartyPatient,
      Organization,
      Patient,
      Visit,
      User,
      RolePermission,
      SupportTicket,
      FamilyShiftFreeformNote,
      ShiftCarePlanItem,
    ]),
    SupportTicketsModule,
    PatientModule,
  ],
  controllers: [FamilyPortalController],
  providers: [FamilyPortalService],
})
export class FamilyPortalModule {}
