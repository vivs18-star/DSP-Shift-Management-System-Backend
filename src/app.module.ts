import { Module } from '@nestjs/common';
import { SentryModule } from '@sentry/nestjs/setup';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { configStore } from '@config/app.config';
import { IDbOptions } from '@common/types';
import { generateDataSourceOptions } from '@config/type-orm/type-orm.config';
import { Entities } from '@config/type-orm/entities';
import { CommonModule } from '@common/common.module';
import { MailModule } from '@shared/mail/mail.module';
import { StorageModule } from '@shared/storage/storage.module';
import { AuthModule } from '@modules/auth/auth.module';
import { VisitModule } from '@modules/visit/visit.module';
import { OrganizationModule } from '@modules/organization/organization.module';
import { PatientModule } from '@modules/patient/patient.module';
import { RolesModule } from '@modules/roles/roles.module';
import { UserModule } from '@modules/user/user.module';
import { CareAvailabilityModule } from '@modules/care-availability/care-availability.module';
import { ActivityLogModule } from '@modules/activity-logs/activity-logs.module';
import { VisitTrackingLogsModule } from './modules/visit-tracking-logs/visit-tracking-logs.module';
import { NotificationModule } from './modules/notification/notification.module';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AUTH_RATE_LIMIT_MESSAGE } from '@common/constants';
import { isSchedulerOwner } from '@common/utils/scheduler-owner.util';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditInterceptor } from '@common/interceptors/audit-logger.interceptor';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { CareCoordinatorModule } from './modules/care-coordinator/care-coordinator.module';
import { FilesModule } from './modules/files/files.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { GroupModule } from './modules/group/group.module';
import { SystemConfigModule } from './modules/system-config/system-config.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { ChatModule } from '@modules/chat/chat.module';
import { FormTemplateModule } from '@modules/form-template/form-template.module';
import { FormFolderModule } from '@modules/form-folder/form-folder.module';
import { FormSubmissionModule } from '@modules/form-submission/form-submission.module';
import { TagsModule } from '@modules/tags/tags.module';
import { RemindersModule } from '@modules/reminders/reminders.module';
import { GeofenceNotificationsModule } from '@modules/geofence-notifications/geofence-notifications.module';
import { RemainingHoursAlertsModule } from '@modules/remaining-hours-alerts/remaining-hours-alerts.module';
import { ClientFileTypesModule } from '@modules/client-file-types/client-file-types.module';
import { ShiftCarePlanModule } from '@modules/shift-care-plan/shift-care-plan.module';
import { ShiftEvidenceModule } from '@modules/shift-evidence/shift-evidence.module';
import { OfflineClockModule } from '@modules/offline-clock/offline-clock.module';
import { ShiftIncidentModule } from '@modules/shift-incident/shift-incident.module';
import { EmergencyPlanModule } from '@modules/emergency-plan/emergency-plan.module';
import { ShiftEmergencyReportModule } from '@modules/shift-emergency-report/shift-emergency-report.module';
import { ShiftMedicalProfessionalVisitModule } from '@modules/shift-medical-professional-visit/shift-medical-professional-visit.module';
import { ShiftBehaviorReportModule } from '@modules/shift-behavior-report/shift-behavior-report.module';
import { ShiftHandoffModule } from '@modules/shift-handoff/shift-handoff.module';
import { ShiftScheduleModule } from '@modules/shift-schedule/shift-schedule.module';
import { DspAvailabilityModule } from '@modules/dsp-availability/dsp-availability.module';
import { HelpChatModule } from '@modules/help-chat/help-chat.module';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { AiAnalyticsModule } from '@modules/ai-analytics/ai-analytics.module';
import { AiAuditModule } from '@modules/ai-audit/ai-audit.module';
import { LlmUsageModule } from '@modules/llm-usage/llm-usage.module';
import { HealthModule } from '@modules/health/health.module';
import { TimeCardAdjustmentModule } from '@modules/time-card-adjustment/time-card-adjustment.module';
import { SupportTicketsModule } from '@modules/support-tickets/support-tickets.module';
import { FamilyPortalModule } from '@modules/family-portal/family-portal.module';
import { AnnouncementModule } from '@modules/announcement/announcement.module';
import { ReleaseUpdateModule } from '@modules/release-update/release-update.module';
import { EventsModule } from '@modules/events/events.module';
import { BlackoutTimeModule } from '@modules/blackout-time/blackout-time.module';
import { SpeechModule } from '@modules/speech/speech.module';
import { TrainingTtsModule } from '@modules/training-tts/training-tts.module';
import { TrainingHubModule } from '@modules/training-hub/training-hub.module';
import { MedicationSupportModule } from '@modules/medication-support/medication-support.module';
import { AddressAutocompleteModule } from '@modules/address-autocomplete/address-autocomplete.module';
import { IntegrationsModule } from '@modules/integrations/integrations.module';
import { ClientCareChangeModule } from '@modules/client-care-change/client-care-change.module';
import { DspApplicationModule } from '@modules/dsp-application/dsp-application.module';
import { DspMatchModule } from '@modules/dsp-match/dsp-match.module';
import { LocationModule } from '@modules/location/location.module';
import { SavedReportsModule } from '@modules/saved-reports/saved-reports.module';
import { HumanReviewModule } from '@modules/human-review/human-review.module';
import { DeveloperApplicationsModule } from '@modules/developer-applications/developer-applications.module';
import { DocumentValidationModule } from '@modules/document-validation/document-validation.module';
import { PublicAppConfigModule } from '@modules/public-app-config/public-app-config.module';
import { OfflineSyncModule } from '@modules/offline-sync/offline-sync.module';
import { BulkImportModule } from '@modules/bulk-import/bulk-import.module';
import { OfflineModule } from '@modules/offline/offline.module';
import { DeveloperPortalModule } from '@modules/developer-portal/developer-portal.module';
import { OfflineCacheModule } from '@modules/offline-cache/offline-cache.module';

@Module({
  imports: [
    SentryModule.forRoot(),
    // Only worker 0 registers the scheduler. PM2 cluster mode would otherwise
    // run all 14 @Cron handlers on every worker. Each of those jobs also takes
    // a Postgres advisory lock, so a second container cannot run it either.
    ...(isSchedulerOwner() ? [ScheduleModule.forRoot()] : []),
    ThrottlerModule.forRoot({
      errorMessage: AUTH_RATE_LIMIT_MESSAGE,
      throttlers: [
        {
          name: 'default',
          ttl: 60_000,
          limit: 100,
        },
      ],
    }),
    EventEmitterModule.forRoot(),
    ConfigModule.forRoot({
      load: [configStore],
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const opts = configService.get<IDbOptions>('database');
        return {
          ...generateDataSourceOptions(opts),
          autoLoadEntities: true,
          retryAttempts: 3,
          retryDelay: 3000,
        };
      },
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature([...Entities]),
    CommonModule,
    MailModule,
    StorageModule,
    AuthModule,
    VisitModule,
    OrganizationModule,
    PatientModule,
    RolesModule,
    UserModule,
    CareAvailabilityModule,
    ActivityLogModule,
    VisitTrackingLogsModule,
    NotificationModule,
    AuditLogsModule,
    CareCoordinatorModule,
    FilesModule,
    DashboardModule,
    GroupModule,
    SystemConfigModule,
    WorkflowModule,
    ActionItemModule,
    ChatModule,
    FormTemplateModule,
    FormFolderModule,
    FormSubmissionModule,
    TagsModule,
    RemindersModule,
    GeofenceNotificationsModule,
    RemainingHoursAlertsModule,
    ClientFileTypesModule,
    ShiftCarePlanModule,
    ShiftEvidenceModule,
    OfflineClockModule,
    ShiftIncidentModule,
    EmergencyPlanModule,
    ShiftEmergencyReportModule,
    ShiftMedicalProfessionalVisitModule,
    ShiftBehaviorReportModule,
    ShiftHandoffModule,
    ShiftScheduleModule,
    DspAvailabilityModule,
    HelpChatModule,
    AiAssistModule,
    AiAnalyticsModule,
    AiAuditModule,
    LlmUsageModule,
    HealthModule,
    TimeCardAdjustmentModule,
    SupportTicketsModule,
    FamilyPortalModule,
    AnnouncementModule,
    ReleaseUpdateModule,
    EventsModule,
    BlackoutTimeModule,
    SpeechModule,
    TrainingTtsModule,
    TrainingHubModule,
    MedicationSupportModule,
    AddressAutocompleteModule,
    IntegrationsModule,
    ClientCareChangeModule,
    DspApplicationModule,
    DspMatchModule,
    LocationModule,
    SavedReportsModule,
    HumanReviewModule,
    DeveloperApplicationsModule,
    DocumentValidationModule,
    PublicAppConfigModule,
    OfflineSyncModule,
    BulkImportModule,
    OfflineModule,
    DeveloperPortalModule,
    OfflineCacheModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
  controllers: [],
})
export class AppModule {}
