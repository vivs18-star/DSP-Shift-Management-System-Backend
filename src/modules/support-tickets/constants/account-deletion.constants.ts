import type { PreferredLanguage } from '@common/constants';

/**
 * Account deletion requests (Apple App Store guideline 5.1.1(v)).
 *
 * Users *request* deletion; their organization's administrator reviews the
 * request in the existing Support Tickets screen and removes the account via
 * the existing user-management delete (a soft delete that keeps visit, shift
 * and EVV records). Requests are never mirrored to the engineering issue
 * tracker.
 */

/** Internal response-time target shown to admins on the ticket (not promised to users). */
export const ACCOUNT_DELETION_RESPONSE_TARGET_DAYS = 30;

export const ACCOUNT_DELETION_REASON_MAX_LENGTH = 1000;

export const ACCOUNT_DELETION_MESSAGES = {
  ALREADY_REQUESTED:
    'An account deletion request is already pending for this account.',
  CREATED: 'Your deletion request was sent.',
  STATUS: 'Account deletion request status',
  SUBJECT: (requesterName: string) =>
    `Account deletion request — ${requesterName}`.slice(0, 500),
  DESCRIPTION: (params: {
    requesterName: string;
    requesterEmail: string | null;
    requesterRole: string | null;
    requestedAt: Date;
    reason: string | null;
  }) => {
    const lines = [
      `${params.requesterName}${params.requesterEmail ? ` (${params.requesterEmail})` : ''} asked for their UnityDSP account to be deleted on ${params.requestedAt.toISOString().slice(0, 10)}.`,
    ];
    if (params.requesterRole) {
      lines.push(`Role: ${params.requesterRole}`);
    }
    lines.push(
      '',
      `Reason: ${params.reason?.trim() || '(none given)'}`,
      '',
      'Next steps for the administrator:',
      '1. Contact the requester if needed (for example, if they are still clocked in or have unfinished paperwork).',
      '2. Remove the account using User Management → Delete. Records the organization is legally required to keep, such as visit and shift records, are retained.',
      `3. Close this ticket with a short note; the requester is notified automatically. Target response time: ${ACCOUNT_DELETION_RESPONSE_TARGET_DAYS} days.`,
    );
    return lines.join('\n');
  },
  NOTIFICATION: {
    STAFF_TITLE: 'New account deletion request',
    STAFF_MESSAGE: (ticketLabel: string) =>
      `A user asked for their account to be deleted — ${ticketLabel}. Review it in Support Tickets.`,
    REQUESTER_TITLE: 'Account deletion requested',
    REQUESTER_MESSAGE: (ticketLabel: string) =>
      `Your deletion request was sent — ${ticketLabel}. Your organization's administrator will review it and may contact you.`,
  },
  EMAIL: {
    STAFF_SUBJECT: (ticketNumber: string) =>
      `${ticketNumber} — New account deletion request`,
    STAFF_HEADING: 'New account deletion request',
    STAFF_MESSAGE:
      'A user asked for their account to be deleted. Review the request in Support Tickets, remove the account via User Management if appropriate, then close the ticket with a short note.',
    REQUESTER_SUBJECT: (ticketNumber: string) =>
      `${ticketNumber} — Account deletion request sent`,
    REQUESTER_HEADING: 'Account deletion request sent',
    REQUESTER_MESSAGE:
      "Your deletion request was sent. Your organization's administrator will review this request and may contact you. Records your organization is legally required to keep, such as visit and shift records, are retained.",
  },
} as const;

export type AccountDeletionCopy = {
  optionDescription: string;
  confirmationTitle: string;
  confirmationMessage: string;
  reasonLabel: string;
  button: string;
  afterSending: string;
  /** Contains the `{date}` placeholder for the client to fill in. */
  status: string;
  privacyPolicyLink: string;
};

/** User-facing copy for the clients (English approved wording from issue #1115). */
export const ACCOUNT_DELETION_COPY: Record<
  PreferredLanguage,
  AccountDeletionCopy
> = {
  en: {
    optionDescription: 'Ask your organization to delete your account.',
    confirmationTitle: 'Request account deletion?',
    confirmationMessage:
      "Your organization's administrator will review this request and may contact you. Records your organization is legally required to keep, such as visit and shift records, are retained.",
    reasonLabel: 'Reason (optional)',
    button: 'Request deletion',
    afterSending: 'Your deletion request was sent.',
    status: 'Deletion requested on {date}',
    privacyPolicyLink: 'Privacy Policy',
  },
  es: {
    optionDescription: 'Pida a su organización que elimine su cuenta.',
    confirmationTitle: '¿Solicitar la eliminación de la cuenta?',
    confirmationMessage:
      'El administrador de su organización revisará esta solicitud y es posible que se comunique con usted. Se conservan los registros que su organización está obligada por ley a mantener, como los registros de visitas y turnos.',
    reasonLabel: 'Motivo (opcional)',
    button: 'Solicitar eliminación',
    afterSending: 'Se envió su solicitud de eliminación.',
    status: 'Eliminación solicitada el {date}',
    privacyPolicyLink: 'Política de privacidad',
  },
  ru: {
    optionDescription: 'Попросите вашу организацию удалить ваш аккаунт.',
    confirmationTitle: 'Запросить удаление аккаунта?',
    confirmationMessage:
      'Администратор вашей организации рассмотрит этот запрос и может связаться с вами. Записи, которые ваша организация обязана хранить по закону, например записи о визитах и сменах, сохраняются.',
    reasonLabel: 'Причина (необязательно)',
    button: 'Запросить удаление',
    afterSending: 'Ваш запрос на удаление отправлен.',
    status: 'Удаление запрошено {date}',
    privacyPolicyLink: 'Политика конфиденциальности',
  },
};
