/**
 * Transport abstraction for outbound email.
 *
 * MailService renders templates and builds the message body; a transport only
 * delivers it. The sender (from / reply-to) is owned by the transport and comes
 * from configuration, so callers can never override the outbound address.
 */
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export type MailRecipients = string | string[];

export interface MailAttachment {
  filename: string;
  /** Raw bytes, or a string (treated as UTF-8). */
  content: Buffer | string;
  contentType?: string;
}

export interface MailMessage {
  to: MailRecipients;
  cc?: MailRecipients;
  bcc?: MailRecipients;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
}

export interface MailTransport {
  /** Provider name, for logs (`smtp` | `graph`). */
  readonly name: string;
  send(message: MailMessage): Promise<void>;
}

/** Normalises `a@x.com, b@y.com` / arrays into a clean list of addresses. */
export function toAddressList(recipients?: MailRecipients): string[] {
  if (!recipients) return [];
  const values = Array.isArray(recipients) ? recipients : [recipients];
  return values
    .flatMap((value) => value.split(/[,;]/))
    .map((value) => value.trim())
    .filter(Boolean);
}
