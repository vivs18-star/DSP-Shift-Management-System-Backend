export enum SupportTicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_ON_USER = 'WAITING_ON_USER',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
  REOPENED = 'REOPENED',
}

export enum SupportTicketPriority {
  CRITICAL = 'CRITICAL',
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

export enum SupportTicketCategory {
  TECHNICAL = 'TECHNICAL',
  BILLING = 'BILLING',
  IT_INFRASTRUCTURE = 'IT_INFRASTRUCTURE',
  GENERAL_SUPPORT = 'GENERAL_SUPPORT',
}

/** AI classification for Help Chat escalations and routing. */
export enum SupportTicketClassification {
  BUG = 'BUG',
  FEATURE = 'FEATURE',
  ANSWERABLE = 'ANSWERABLE',
}

export enum SupportTicketSource {
  MANUAL = 'MANUAL',
  HELP_CHAT_ESCALATION = 'HELP_CHAT_ESCALATION',
  /** In-app "Delete Account" request; reviewed by the org admin. Never mirrored to GitHub. */
  ACCOUNT_DELETION = 'ACCOUNT_DELETION',
}

/** Human label for the admin Support Tickets screen, keyed by source. */
export const SUPPORT_TICKET_SOURCE_LABELS: Record<SupportTicketSource, string> =
  {
    [SupportTicketSource.MANUAL]: 'Manual',
    [SupportTicketSource.HELP_CHAT_ESCALATION]: 'Help chat',
    [SupportTicketSource.ACCOUNT_DELETION]: 'Account deletion',
  };

/**
 * Sources that hold personal details and must stay inside UnityDSP —
 * they are never copied into the engineering issue tracker.
 */
export const SUPPORT_TICKET_SOURCES_EXCLUDED_FROM_GITHUB =
  new Set<SupportTicketSource>([SupportTicketSource.ACCOUNT_DELETION]);

export enum SupportTicketRoutedTeam {
  TECHNICAL = 'TECHNICAL',
  BILLING = 'BILLING',
  IT = 'IT',
  SUPPORT = 'SUPPORT',
}

/** Org group used as a ticket queue; assign here to open a GitHub issue. */
export const TECHNICAL_SUPPORT_GROUP_NAME = 'Technical Support';

export enum SupportTicketEventType {
  CREATED = 'CREATED',
  ASSIGNED = 'ASSIGNED',
  REASSIGNED = 'REASSIGNED',
  ROUTED = 'ROUTED',
  STATUS_CHANGED = 'STATUS_CHANGED',
  REPLY_ADDED = 'REPLY_ADDED',
  INTERNAL_NOTE_ADDED = 'INTERNAL_NOTE_ADDED',
  ATTACHMENT_REMOVED = 'ATTACHMENT_REMOVED',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
  REOPENED = 'REOPENED',
}

export const SUPPORT_TICKET_CATEGORY_TO_TEAM: Record<
  SupportTicketCategory,
  SupportTicketRoutedTeam
> = {
  [SupportTicketCategory.TECHNICAL]: SupportTicketRoutedTeam.TECHNICAL,
  [SupportTicketCategory.BILLING]: SupportTicketRoutedTeam.BILLING,
  [SupportTicketCategory.IT_INFRASTRUCTURE]: SupportTicketRoutedTeam.IT,
  [SupportTicketCategory.GENERAL_SUPPORT]: SupportTicketRoutedTeam.SUPPORT,
};

/** BUG/FEATURE always route to Technical Support employee queue. */
export const SUPPORT_TICKET_CLASSIFICATION_TO_TEAM: Partial<
  Record<SupportTicketClassification, SupportTicketRoutedTeam>
> = {
  [SupportTicketClassification.BUG]: SupportTicketRoutedTeam.TECHNICAL,
  [SupportTicketClassification.FEATURE]: SupportTicketRoutedTeam.TECHNICAL,
};

export const SUPPORT_TICKET_GITHUB_CLASSIFICATIONS =
  new Set<SupportTicketClassification>([
    SupportTicketClassification.BUG,
    SupportTicketClassification.FEATURE,
  ]);

export const SUPPORT_TICKET_NUMBER_PREFIX = 'RG';

export const SUPPORT_TICKET_CONCLUSION_MAX_LENGTH = 2000;

export const SUPPORT_TICKET_CONCLUDING_STATUSES = new Set<SupportTicketStatus>([
  SupportTicketStatus.RESOLVED,
  SupportTicketStatus.CLOSED,
]);

/** Statuses that still need action — used for duplicate-request checks. */
export const SUPPORT_TICKET_OPEN_STATUSES: SupportTicketStatus[] = [
  SupportTicketStatus.OPEN,
  SupportTicketStatus.IN_PROGRESS,
  SupportTicketStatus.WAITING_ON_USER,
  SupportTicketStatus.REOPENED,
];

export const SUPPORT_TICKET_MESSAGES = {
  CONCLUSION_REQUIRED:
    'A conclusion is required when resolving or closing a ticket.',
  STATUS_CHANGED: (from: SupportTicketStatus, to: SupportTicketStatus) =>
    `Status changed from ${from} to ${to}.`,
  STATUS_CHANGED_WITH_CONCLUSION: (
    from: SupportTicketStatus,
    to: SupportTicketStatus,
    conclusion: string,
  ) => `Status changed from ${from} to ${to}. Conclusion: ${conclusion}`,
  NOTIFICATION_TITLE: {
    STATUS_UPDATED: 'Technical support ticket status updated',
    RESOLVED: 'Technical support ticket resolved',
    CLOSED: 'Technical support ticket closed',
  },
  NOTIFICATION_STATUS: (ticketLabel: string, statusLabel: string) =>
    `${ticketLabel} is now ${statusLabel}.`,
  NOTIFICATION_CONCLUSION: (
    ticketLabel: string,
    statusLabel: string,
    conclusion: string,
  ) => `${ticketLabel} was ${statusLabel}. Conclusion: ${conclusion}`,
  EMAIL_SUBJECT: (ticketNumber: string, statusLabel: string) =>
    `${ticketNumber} — Technical support ticket ${statusLabel}`,
  EMAIL: {
    CREATED: {
      REQUESTER_SUBJECT: (ticketNumber: string) =>
        `${ticketNumber} — Technical support ticket submitted`,
      REQUESTER_HEADING: 'Technical support ticket submitted',
      REQUESTER_MESSAGE:
        'Your technical support ticket was created successfully. Our technical support team will follow up.',
      STAFF_SUBJECT: (ticketNumber: string) =>
        `${ticketNumber} — New technical support ticket`,
      STAFF_HEADING: 'New technical support ticket',
      STAFF_MESSAGE:
        'A new technical support ticket was submitted and is ready for review.',
    },
    ASSIGNED: {
      SUBJECT: (ticketNumber: string) =>
        `${ticketNumber} — Technical support ticket assigned`,
      HEADING: 'Technical support ticket assigned',
      MESSAGE: 'This technical support ticket has been assigned to you.',
    },
    REPLY: {
      SUBJECT: (ticketNumber: string) =>
        `${ticketNumber} — New technical support ticket reply`,
      HEADING: 'New technical support ticket reply',
      MESSAGE: 'A new reply was added to this technical support ticket.',
    },
  },
} as const;
