import { combineName } from '@common/utils';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicket } from '../entities/support-ticket.entity';
import { SUPPORT_TICKET_SOURCE_LABELS } from '../constants/support-ticket.constants';
import { SupportTicketAttachment } from '../entities/support-ticket-attachment.entity';
import { SupportTicketEvent } from '../entities/support-ticket-event.entity';
import { SupportTicketInternalNote } from '../entities/support-ticket-internal-note.entity';
import { SupportTicketMessage } from '../entities/support-ticket-message.entity';

const formatUserName = (user?: User | null): string | null => {
  if (!user) return null;
  return combineName({ names: [user.firstName, user.lastName] });
};

const formatPatientName = (patient?: Patient | null): string | null => {
  if (!patient) return null;
  return combineName({ names: [patient.firstName, patient.lastName] });
};

export const toSupportTicketUserSummary = (user?: User | null) => {
  if (!user) return null;
  return {
    id: user.id,
    name: formatUserName(user),
    email: user.email ?? null,
  };
};

export const toSupportTicketListItemDto = (ticket: SupportTicket) => ({
  id: ticket.id,
  ticketNumber: ticket.ticketNumber,
  subject: ticket.subject,
  status: ticket.status,
  priority: ticket.priority,
  issueCategory: ticket.issueCategory,
  classification: ticket.classification ?? null,
  routedTeam: ticket.routedTeam,
  source: ticket.source,
  sourceLabel: SUPPORT_TICKET_SOURCE_LABELS[ticket.source] ?? null,
  requester: toSupportTicketUserSummary(ticket.requesterUser),
  assignedTo: ticket.assignedToUser
    ? toSupportTicketUserSummary(ticket.assignedToUser)
    : ticket.assignedToGroup
      ? {
          id: ticket.assignedToGroup.id,
          name: ticket.assignedToGroup.name,
          email: null,
        }
      : null,
  assignedToKind: ticket.assignedToUser
    ? ('user' as const)
    : ticket.assignedToGroup
      ? ('group' as const)
      : null,
  assignedToGroupId: ticket.assignedToGroupId ?? null,
  dsp: toSupportTicketUserSummary(ticket.dspUser),
  clientName: formatPatientName(ticket.patient),
  visitId: ticket.visitId,
  githubIssueNumber: ticket.githubIssueNumber ?? null,
  githubIssueUrl: ticket.githubIssueUrl ?? null,
  createdAt: ticket.createdAt,
  updatedAt: ticket.updatedAt,
  resolvedAt: ticket.resolvedAt,
  closedAt: ticket.closedAt,
});

export const toSupportTicketMessageDto = (message: SupportTicketMessage) => ({
  id: message.id,
  body: message.body,
  isInternal: message.isInternal,
  author: toSupportTicketUserSummary(message.authorUser),
  attachments: (message.attachments ?? []).map(toSupportTicketAttachmentDto),
  createdAt: message.createdAt,
});

export const toSupportTicketInternalNoteDto = (
  note: SupportTicketInternalNote,
) => ({
  id: note.id,
  body: note.body,
  author: toSupportTicketUserSummary(note.authorUser),
  attachments: (note.attachments ?? []).map(toSupportTicketAttachmentDto),
  createdAt: note.createdAt,
});

export const toSupportTicketAttachmentDto = (
  attachment: SupportTicketAttachment,
) => ({
  id: attachment.id,
  fileId: attachment.fileId,
  originalFilename: attachment.file?.originalFilename ?? null,
  mimeType: attachment.file?.mimeType ?? null,
  byteSize: attachment.file?.byteSize ?? null,
  uploadedBy: toSupportTicketUserSummary(attachment.uploadedByUser),
  createdAt: attachment.createdAt,
});

export const toSupportTicketEventDto = (event: SupportTicketEvent) => ({
  id: event.id,
  eventType: event.eventType,
  message: event.message,
  actor: toSupportTicketUserSummary(event.actorUser),
  metadata: event.metadata,
  createdAt: event.createdAt,
});

export const toSupportTicketDetailDto = (
  ticket: SupportTicket,
  options: { includeInternalNotes: boolean },
) => ({
  ...toSupportTicketListItemDto(ticket),
  description: ticket.description,
  createdBy: toSupportTicketUserSummary(ticket.createdByUser),
  patientId: ticket.patientId,
  helpChatSessionId: ticket.helpChatSessionId,
  helpChatHandoffActive: ticket.helpChatSession?.humanHandoffActive ?? false,
  escalationReason: ticket.escalationReason,
  conclusion: ticket.conclusion,
  reopenedAt: ticket.reopenedAt,
  messages: (ticket.messages ?? []).map(toSupportTicketMessageDto),
  internalNotes: options.includeInternalNotes
    ? (ticket.internalNotes ?? []).map(toSupportTicketInternalNoteDto)
    : undefined,
  attachments: (ticket.attachments ?? [])
    .filter((attachment) => !attachment.messageId && !attachment.internalNoteId)
    .map(toSupportTicketAttachmentDto),
  events: (ticket.events ?? []).map(toSupportTicketEventDto),
});
