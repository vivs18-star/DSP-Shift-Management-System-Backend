import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { Notification } from '@modules/notification/entity/notification.entity';
import { UserNotificationPreference } from '@modules/notification/entity/user-notification-preference.entity';
import { EmailAlertConfig } from '@modules/notification/email-alert/entities/email-alert-config.entity';
import { EmailAlertDeliveryLog } from '@modules/notification/email-alert/entities/email-alert-delivery-log.entity';
import { EmailAlertHardCodedDeliveryLog } from '@modules/notification/email-alert/entities/email-alert-hard-coded-delivery-log.entity';
import { NotificationTemplate } from '@modules/notification/notification-template/entities/notification-template.entity';
import { NotificationTemplateAvailability } from '@modules/notification/notification-template/entities/notification-template-availability.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ClientRelationsCall } from '@modules/patient/entities/client-relations-call.entity';
import { ClientChecklistChangeLog } from '@modules/patient/entities/client-checklist-change-log.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { VisitBreakInterval } from '@modules/visit/entities/visit-break-interval.entity';
import { BillingExport } from '@modules/visit/entities/billing-export.entity';
import { BillingExportItem } from '@modules/visit/entities/billing-export-item.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { AuditLog } from '@modules/audit-logs/entities/audit-log.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { Workflow } from '@modules/workflow/entities/workflow.entity';
import { WorkflowStep } from '@modules/workflow/entities/workflow-step.entity';
import { WorkflowConnection } from '@modules/workflow/entities/workflow-connection.entity';
import { WorkflowLog } from '@modules/workflow/entities/workflow-log.entity';
import { WorkflowScheduledJob } from '@modules/workflow/entities/workflow-scheduled-job.entity';
import { WorkflowNotificationDeliveryLog } from '@modules/workflow/entities/workflow-notification-delivery-log.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { ChatThread } from '@modules/chat/entities/chat-thread.entity';
import { ChatThreadParticipant } from '@modules/chat/entities/chat-thread-participant.entity';
import { ChatMessage } from '@modules/chat/entities/chat-message.entity';
import { ChatMessageAttachment } from '@modules/chat/entities/chat-message-attachment.entity';
import { ChatThreadTag } from '@modules/chat/entities/chat-thread-tag.entity';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { FormTemplateVersion } from '@modules/form-template/entities/form-template-version.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { Tag } from '@modules/tags/entities/tag.entity';
import { TagAssignment } from '@modules/tags/entities/tag-assignment.entity';
import { TagRole } from '@modules/tags/entities/tag-role.entity';
import { GeofenceNotificationDeliveryLog } from '@modules/geofence-notifications/entities/geofence-notification-delivery-log.entity';
import { GeofenceNotificationSetting } from '@modules/geofence-notifications/entities/geofence-notification-setting.entity';
import { RemainingHoursAlertDeliveryLog } from '@modules/remaining-hours-alerts/entities/remaining-hours-alert-delivery-log.entity';
import { RemainingHoursAlertSetting } from '@modules/remaining-hours-alerts/entities/remaining-hours-alert-setting.entity';
import { Reminder } from '@modules/reminders/entities/reminder.entity';
import { ClientReminderAssignment } from '@modules/reminders/entities/client-reminder-assignment.entity';
import { ReminderAcknowledgement } from '@modules/reminders/entities/reminder-acknowledgement.entity';
import { RoleNotificationEmail } from '@modules/roles/entities/role-notification-email.entity';
import { RolePermissionHistory } from '@modules/roles/entities/role-permission-history.entity';
import { UserCertificationLicense } from '@modules/user/entities/user-certification-license.entity';
import { UserContinuingEducation } from '@modules/user/entities/user-continuing-education.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { ClientCareChangeAcknowledgement } from '@modules/client-care-change/entities/client-care-change-acknowledgement.entity';
import { ClientCareChangeEvent } from '@modules/client-care-change/entities/client-care-change-event.entity';
import { ShiftCarePlanSnapshot } from '@modules/shift-care-plan/entities/shift-care-plan-snapshot.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { ShiftCarePlanItemAudit } from '@modules/shift-care-plan/entities/shift-care-plan-item-audit.entity';
import { ShiftEvidence } from '@modules/shift-evidence/entities/shift-evidence.entity';
import { ShiftIncident } from '@modules/shift-incident/entities/shift-incident.entity';
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { AuthRevokedSession } from '@modules/auth/entities/auth-revoked-session.entity';
import { AuthRefreshToken } from '@modules/auth/entities/auth-refresh-token.entity';
import { ShiftEmergencyReport } from '@modules/shift-emergency-report/entities/shift-emergency-report.entity';
import { ShiftMedicalProfessionalVisit } from '@modules/shift-medical-professional-visit/entities/shift-medical-professional-visit.entity';
import { AiSuggestion } from '@modules/ai-assist/entities/ai-suggestion.entity';
import { AiSuggestionEvent } from '@modules/ai-assist/entities/ai-suggestion-event.entity';
import { ClientChecklistJob } from '@modules/ai-assist/entities/client-checklist-job.entity';
import { LlmUsageRecord } from '@modules/ai-assist/entities/llm-usage-record.entity';
import { AiAuditRun } from '@modules/ai-audit/entities/ai-audit-run.entity';
import { AiAuditResult } from '@modules/ai-audit/entities/ai-audit-result.entity';
import { TimeCardAdjustmentRequest } from '@modules/time-card-adjustment/entities/time-card-adjustment-request.entity';
import { HelpChatSession } from '@modules/help-chat/entities/help-chat-session.entity';
import { HelpChatMessage } from '@modules/help-chat/entities/help-chat-message.entity';
import { ShiftSchedule } from '@modules/shift-schedule/entities/shift-schedule.entity';
import { ShiftScheduleSlot } from '@modules/shift-schedule/entities/shift-schedule-slot.entity';
import { ShiftScheduleException } from '@modules/shift-schedule/entities/shift-schedule-exception.entity';
import { DspAvailability } from '@modules/dsp-availability/entities/dsp-availability.entity';
import { DspAvailabilityDay } from '@modules/dsp-availability/entities/dsp-availability-day.entity';
import { DspAvailabilityInterval } from '@modules/dsp-availability/entities/dsp-availability-interval.entity';
import { DspAvailabilityExcludeDate } from '@modules/dsp-availability/entities/dsp-availability-exclude-date.entity';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { SupportTicketMessage } from '@modules/support-tickets/entities/support-ticket-message.entity';
import { SupportTicketInternalNote } from '@modules/support-tickets/entities/support-ticket-internal-note.entity';
import { SupportTicketAttachment } from '@modules/support-tickets/entities/support-ticket-attachment.entity';
import { SupportTicketEvent } from '@modules/support-tickets/entities/support-ticket-event.entity';
import { SupportTicketNumberCounter } from '@modules/support-tickets/entities/support-ticket-number-counter.entity';
import { FamilyShiftFreeformNote } from '@modules/family-portal/entities/family-shift-freeform-note.entity';
import { Announcement } from '@modules/announcement/entities/announcement.entity';
import { AnnouncementTarget } from '@modules/announcement/entities/announcement-target.entity';
import { AnnouncementReaction } from '@modules/announcement/entities/announcement-reaction.entity';
import { AnnouncementRead } from '@modules/announcement/entities/announcement-read.entity';
import { AnnouncementComment } from '@modules/announcement/entities/announcement-comment.entity';
import { CalendarEvent } from '@modules/events/entities/event.entity';
import { EventTarget } from '@modules/events/entities/event-target.entity';
import { EventIcsToken } from '@modules/events/entities/event-ics-token.entity';
import { BlackoutTime } from '@modules/blackout-time/entities/blackout-time.entity';
import { BlackoutExceptionRequest } from '@modules/blackout-time/entities/blackout-exception-request.entity';
import { CareSession } from '@modules/visit/entities/care-session.entity';
import { CareStaffingInterval } from '@modules/visit/entities/care-staffing-interval.entity';
import { TwoToOneConfirmation } from '@modules/visit/entities/two-to-one-confirmation.entity';
import { MedicationLogEntry } from '@modules/medication-support/entities/medication-log-entry.entity';
import { AdminDashboardLayout } from '@modules/dashboard/entities/admin-dashboard-layout.entity';
import { eXPRESTemplate } from '@modules/integrations/entities/eXPRES-template.entity';
import { eXPRESDestinationMapping } from '@modules/integrations/entities/eXPRES-destination-mapping.entity';
import { PatientPoolAllocation } from '@modules/patient/entities/patient-pool-allocation.entity';
import { PatientPoolMonthlyBucket } from '@modules/patient/entities/patient-pool-monthly-bucket.entity';
import { Release } from '@modules/release-update/entities/release.entity';
import { ReleaseRoleTarget } from '@modules/release-update/entities/release-role-target.entity';
import { ReleaseUpdate } from '@modules/release-update/entities/release-update.entity';
import { ReleaseUpdateRead } from '@modules/release-update/entities/release-update-read.entity';
import { DspCareProfile } from '@modules/care-availability/entities/dsp-care-profile.entity';
import { DspCareSelection } from '@modules/care-availability/entities/dsp-care-selection.entity';
import { DspApplication } from '@modules/dsp-application/entities/dsp-application.entity';
import { Country } from '@modules/location/entities/country.entity';
import { State as LocationState } from '@modules/location/entities/state.entity';
import { County } from '@modules/location/entities/county.entity';
import { City } from '@modules/location/entities/city.entity';
import { DspApplicationSelection } from '@modules/dsp-application/entities/dsp-application-selection.entity';
import { DspMatchMissedEvent } from '@modules/dsp-match/entities/dsp-match-missed-event.entity';
import { DspMatchOfferSnooze } from '@modules/dsp-match/entities/dsp-match-offer-snooze.entity';
import { DspMatchOfferToken } from '@modules/dsp-match/entities/dsp-match-offer-token.entity';
import { ReportFolder } from '@modules/saved-reports/entities/report-folder.entity';
import { SavedReport } from '@modules/saved-reports/entities/saved-report.entity';
import { SavedReportShare } from '@modules/saved-reports/entities/saved-report-share.entity';
import { SyncRejection } from '@modules/visit/entities/sync-rejection.entity';
import { HumanReviewItem } from '@modules/human-review/entities/human-review-item.entity';
import { DeveloperApplication } from '@modules/developer-applications/entities/developer-application.entity';
import { DeveloperApplicationCredential } from '@modules/developer-applications/entities/developer-application-credential.entity';
import { OfflineSyncAction } from '@modules/offline-sync/entities/offline-sync-action.entity';
import { OfflineSyncActionEvent } from '@modules/offline-sync/entities/offline-sync-action-event.entity';
import { DocumentValidationRun } from '@modules/document-validation/entities/document-validation-run.entity';
import { DocumentValidationFinding } from '@modules/document-validation/entities/document-validation-finding.entity';
import { PortalUser } from '@modules/developer-portal/entities/portal-user.entity';
import { PortalAuditLog } from '@modules/developer-portal/entities/portal-audit-log.entity';
import { OfflineClockEvent } from '@modules/offline-clock/entities/offline-clock-event.entity';

export const Entities = [
  User,
  Visit,
  Role,
  RolePermission,
  Patient,
  Organization,
  OrgUser,
  CaregiverPatient,
  ResponsiblePartyPatient,
  VisitTrackingLog,
  VisitBreakInterval,
  SyncRejection,
  OfflineClockEvent,
  BillingExport,
  BillingExportItem,
  Notification,
  UserNotificationPreference,
  EmailAlertConfig,
  EmailAlertDeliveryLog,
  EmailAlertHardCodedDeliveryLog,
  NotificationTemplate,
  NotificationTemplateAvailability,
  AuditLog,
  CareCoordinator,
  CareCoordinatorPatient,
  FileRecord,
  Group,
  GroupMember,
  SystemConfig,
  Workflow,
  WorkflowStep,
  WorkflowConnection,
  WorkflowLog,
  WorkflowScheduledJob,
  WorkflowNotificationDeliveryLog,
  ActionItem,
  ChatThread,
  ChatThreadParticipant,
  ChatMessage,
  ChatMessageAttachment,
  ChatThreadTag,
  FormTemplate,
  FormTemplateVersion,
  FormSubmission,
  Tag,
  TagRole,
  TagAssignment,
  Reminder,
  ClientReminderAssignment,
  ReminderAcknowledgement,
  GeofenceNotificationSetting,
  GeofenceNotificationDeliveryLog,
  RemainingHoursAlertSetting,
  RemainingHoursAlertDeliveryLog,
  RoleNotificationEmail,
  RolePermissionHistory,
  UserCertificationLicense,
  UserContinuingEducation,
  ClientFileType,
  ClientCareChangeEvent,
  ClientCareChangeAcknowledgement,
  ShiftCarePlanSnapshot,
  ShiftCarePlanItem,
  ShiftCarePlanItemAudit,
  ShiftEvidence,
  ShiftIncident,
  EmergencyPlan,
  AuthRevokedSession,
  AuthRefreshToken,
  ShiftEmergencyReport,
  ShiftMedicalProfessionalVisit,
  AiSuggestion,
  AiSuggestionEvent,
  ClientChecklistJob,
  LlmUsageRecord,
  AiAuditRun,
  AiAuditResult,
  TimeCardAdjustmentRequest,
  HelpChatSession,
  HelpChatMessage,
  ShiftSchedule,
  ShiftScheduleSlot,
  ShiftScheduleException,
  DspAvailability,
  DspAvailabilityDay,
  DspAvailabilityInterval,
  DspAvailabilityExcludeDate,
  SupportTicket,
  SupportTicketMessage,
  SupportTicketInternalNote,
  SupportTicketAttachment,
  SupportTicketEvent,
  SupportTicketNumberCounter,
  FamilyShiftFreeformNote,
  Announcement,
  AnnouncementTarget,
  AnnouncementReaction,
  AnnouncementRead,
  AnnouncementComment,
  CalendarEvent,
  EventTarget,
  EventIcsToken,
  BlackoutTime,
  BlackoutExceptionRequest,
  CareSession,
  CareStaffingInterval,
  TwoToOneConfirmation,
  MedicationLogEntry,
  ClientRelationsCall,
  ClientChecklistChangeLog,
  AdminDashboardLayout,
  eXPRESTemplate,
  eXPRESDestinationMapping,
  PatientPoolAllocation,
  PatientPoolMonthlyBucket,
  Release,
  ReleaseRoleTarget,
  ReleaseUpdate,
  ReleaseUpdateRead,
  DspCareProfile,
  DspCareSelection,
  DspApplication,
  DspApplicationSelection,
  DspMatchMissedEvent,
  DspMatchOfferSnooze,
  DspMatchOfferToken,
  Country,
  LocationState,
  County,
  City,
  ReportFolder,
  SavedReport,
  SavedReportShare,
  HumanReviewItem,
  DeveloperApplication,
  DeveloperApplicationCredential,
  OfflineSyncAction,
  OfflineSyncActionEvent,
  DocumentValidationRun,
  DocumentValidationFinding,
  PortalUser,
  PortalAuditLog,
] as const;
