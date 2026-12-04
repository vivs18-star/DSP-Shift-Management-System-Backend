import { Module, forwardRef } from '@nestjs/common';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { PatientService } from './patient.service';
import { PatientController } from './patient.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Patient } from './entities/patient.entity';
import { PatientHoursAdjustment } from './entities/patient-hours-adjustment.entity';
import { PatientHoursMonthlyBucket } from './entities/patient-hours-monthly-bucket.entity';
import { User } from '@modules/user/entities/user.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { RemindersModule } from '@modules/reminders/reminders.module';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { FilesModule } from '@modules/files/files.module';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ShiftCarePlanModule } from '@modules/shift-care-plan/shift-care-plan.module';
import { ShiftScheduleModule } from '@modules/shift-schedule/shift-schedule.module';
import { ClientCareChangeModule } from '@modules/client-care-change/client-care-change.module';
import { VisitModule } from '@modules/visit/visit.module';
import { PatientHoursService } from './patient-hours.service';
import { PatientMilesService } from './patient-miles.service';
import { ClientRelationsCallService } from './client-relations-call.service';
import { ShiftFormDispatchService } from './shift-form-dispatch.service';
import { ShiftFormExtractionService } from './shift-form-extraction.service';
import { ShiftFormUploadService } from './shift-form-upload.service';
import { ShiftFormsController } from './shift-forms.controller';
import { ClientDocumentAiClient } from './client-document-ai.client';
import { ClientDocumentPrefillService } from './client-document-prefill.service';
import { MailModule } from '@shared/mail/mail.module';
import { ClientRelationsCall } from './entities/client-relations-call.entity';
import { PatientMilesAdjustment } from './entities/patient-miles-adjustment.entity';
import { PatientMilesMonthlyBucket } from './entities/patient-miles-monthly-bucket.entity';
import { PatientPoolAllocation } from './entities/patient-pool-allocation.entity';
import { PatientPoolMonthlyBucket } from './entities/patient-pool-monthly-bucket.entity';
import { ClientAuditExportService } from './client-audit-export.service';
import { ChatThreadTag } from '@modules/chat/entities/chat-thread-tag.entity';
import { ChatMessage } from '@modules/chat/entities/chat-message.entity';
import { ChatThread } from '@modules/chat/entities/chat-thread.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { FamilyShiftFreeformNote } from '@modules/family-portal/entities/family-shift-freeform-note.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';

@Module({
  controllers: [PatientController, ShiftFormsController],
  providers: [
    PatientService,
    PatientHoursService,
    PatientMilesService,
    ClientRelationsCallService,
    ClientAuditExportService,
    ShiftFormDispatchService,
    ShiftFormExtractionService,
    ShiftFormUploadService,
    ClientDocumentAiClient,
    ClientDocumentPrefillService,
  ],
  exports: [
    PatientService,
    PatientHoursService,
    PatientMilesService,
    ClientRelationsCallService,
    ClientAuditExportService,
    ShiftFormDispatchService,
    ShiftFormExtractionService,
    ShiftFormUploadService,
  ],
  imports: [
    AiAssistModule,
    MailModule,
    FilesModule,
    ShiftCarePlanModule,
    forwardRef(() => VisitModule),
    TypeOrmModule.forFeature([
      Organization,
      Patient,
      PatientHoursAdjustment,
      PatientHoursMonthlyBucket,
      PatientMilesAdjustment,
      PatientMilesMonthlyBucket,
      PatientPoolAllocation,
      PatientPoolMonthlyBucket,
      ClientRelationsCall,
      User,
      CaregiverPatient,
      ResponsiblePartyPatient,
      CareCoordinatorPatient,
      CareCoordinator,
      Visit,
      FileRecord,
      ClientFileType,
      RolePermission,
      ChatThreadTag,
      ChatMessage,
      ChatThread,
      ShiftCarePlanItem,
      FamilyShiftFreeformNote,
      SystemConfig,
    ]),
    RemindersModule,
    ShiftScheduleModule,
    ClientCareChangeModule,
  ],
})
export class PatientModule {}
