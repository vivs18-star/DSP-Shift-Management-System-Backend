import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { ShiftCarePlanSnapshot } from '@modules/shift-care-plan/entities/shift-care-plan-snapshot.entity';
import { ShiftEvidence } from '@modules/shift-evidence/entities/shift-evidence.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FilesModule } from '@modules/files/files.module';
import { NotificationModule } from '@modules/notification/notification.module';
import { Patient } from '@modules/patient/entities/patient.entity';
import { MailModule } from '@shared/mail/mail.module';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitModule } from '@modules/visit/visit.module';
import { AiSuggestion } from './entities/ai-suggestion.entity';
import { AiSuggestionEvent } from './entities/ai-suggestion-event.entity';
import { ClientChecklistJob } from './entities/client-checklist-job.entity';
import { AiAssistController } from './ai-assist.controller';
import { AiAssistService } from './ai-assist.service';
import { ClientChecklistJobNotifier } from './client-checklist-job.notifier';
import { ClientChecklistJobRunner } from './client-checklist-job.runner';
import { ClientChecklistJobService } from './client-checklist-job.service';
import { ClientChecklistController } from './client-checklist.controller';
import { ClientChecklistService } from './client-checklist.service';
import { ClientNoteSummaryController } from './client-note-summary.controller';
import { ClientNoteSummaryService } from './client-note-summary.service';
import { DocumentTextExtractor } from './document-text.extractor';
import { IncidentCreationService } from './incident-creation.service';
import { PdfOcrExtractor } from './pdf-ocr.extractor';
import { ShiftSummaryClient } from './shift-summary.client';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiSuggestion,
      AiSuggestionEvent,
      Visit,
      Patient,
      User,
      Role,
      ActionItem,
      ShiftCarePlanItem,
      ShiftCarePlanSnapshot,
      ShiftEvidence,
      RolePermission,
      FileRecord,
      ClientFileType,
      ClientChecklistJob,
    ]),
    FilesModule,
    MailModule,
    NotificationModule,
    forwardRef(() => VisitModule),
  ],
  controllers: [
    AiAssistController,
    ClientNoteSummaryController,
    ClientChecklistController,
  ],
  providers: [
    AiAssistService,
    ClientNoteSummaryService,
    ClientChecklistService,
    ClientChecklistJobNotifier,
    ClientChecklistJobRunner,
    ClientChecklistJobService,
    DocumentTextExtractor,
    IncidentCreationService,
    PdfOcrExtractor,
    ShiftSummaryClient,
  ],
  exports: [
    AiAssistService,
    DocumentTextExtractor,
    IncidentCreationService,
    ShiftSummaryClient,
  ],
})
export class AiAssistModule {}
