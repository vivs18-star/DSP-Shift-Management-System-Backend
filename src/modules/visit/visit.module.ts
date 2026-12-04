import { Module, forwardRef } from '@nestjs/common';
import { VisitService } from './visit.service';
import { VisitController } from './visit.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Visit } from './entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { MulterModule } from '@nestjs/platform-express';
import { MulterConfigService } from '@shared/file-upload';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { WorkflowModule } from '@modules/workflow/workflow.module';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { VisitBreakInterval } from './entities/visit-break-interval.entity';
import { SyncRejection } from './entities/sync-rejection.entity';
import { BillingExport } from './entities/billing-export.entity';
import { BillingExportItem } from './entities/billing-export-item.entity';
import { PatientModule } from '@modules/patient/patient.module';
import { ShiftCarePlanModule } from '@modules/shift-care-plan/shift-care-plan.module';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { PreviousSessionReviewService } from './previous-session-review.service';
import { ShiftHandoffModule } from '@modules/shift-handoff/shift-handoff.module';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { IncidentKeywordModule } from '@modules/incident-keyword/incident-keyword.module';
import { BlackoutTimeModule } from '@modules/blackout-time/blackout-time.module';
import { ClientCareChangeModule } from '@modules/client-care-change/client-care-change.module';
import { RemainingHoursAlertsModule } from '@modules/remaining-hours-alerts/remaining-hours-alerts.module';
import { CareSession } from './entities/care-session.entity';
import { CareStaffingInterval } from './entities/care-staffing-interval.entity';
import { TwoToOneConfirmation } from './entities/two-to-one-confirmation.entity';
import { CareSessionService } from './care-session.service';
import { OfflineBreakService } from './offline-break.service';
import { AiNoteReviewService } from './ai-note-review.service';
import { FamilyShiftFreeformNote } from '@modules/family-portal/entities/family-shift-freeform-note.entity';
import { TimeCardAdjustmentRequest } from '@modules/time-card-adjustment/entities/time-card-adjustment-request.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Visit,
      Organization,
      Patient,
      User,
      VisitTrackingLog,
      VisitBreakInterval,
      SyncRejection,
      BillingExport,
      BillingExportItem,
      RolePermission,
      ShiftCarePlanItem,
      CareSession,
      CareStaffingInterval,
      TwoToOneConfirmation,
      TimeCardAdjustmentRequest,
      FamilyShiftFreeformNote,
    ]),
    MulterModule.registerAsync({
      useClass: MulterConfigService,
    }),
    NotificationModule,
    WorkflowModule,
    ActionItemModule,
    PatientModule,
    ShiftCarePlanModule,
    ShiftHandoffModule,
    IncidentKeywordModule,
    forwardRef(() => AiAssistModule),
    BlackoutTimeModule,
    RemainingHoursAlertsModule,
    ClientCareChangeModule,
  ],
  controllers: [VisitController],
  providers: [
    VisitService,
    PreviousSessionReviewService,
    CareSessionService,
    OfflineBreakService,
    AiNoteReviewService,
  ],
  exports: [VisitService, CareSessionService, OfflineBreakService],
})
export class VisitModule {}
