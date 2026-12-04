import type { MailerService } from '@nestjs-modules/mailer';
import type { SmtpProviderConfig } from '@config/mail-provider.config';
import {
  MailMessage,
  MailTransport,
  toAddressList,
} from './mail-transport.interface';

/**
 * SMTP transport (nodemailer via @nestjs-modules/mailer).
 *
 * HTML + plaintext are always sent so Nodemailer emits
 * `Content-Type: multipart/alternative; boundary=...`.
 * Do not set Content-Type by hand — that drops the MIME boundary.
 */
export class SmtpMailTransport implements MailTransport {
  readonly name = 'smtp';

  constructor(
    private readonly mailerService: Pick<MailerService, 'sendMail'>,
    private readonly config: SmtpProviderConfig,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const fromAddress = this.config.senderAddress;
    const fromDomain = fromAddress.split('@')[1] || 'unitydsp.com';
    const to = toAddressList(message.to);
    const cc = toAddressList(message.cc);
    const bcc = toAddressList(message.bcc);

    await this.mailerService.sendMail({
      from: {
        name: this.config.senderName,
        address: fromAddress,
      },
      replyTo: fromAddress,
      to: typeof message.to === 'string' ? message.to : to,
      ...(cc.length ? { cc } : {}),
      ...(bcc.length ? { bcc } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((a) => ({
              filename: a.filename,
              content: a.content,
              contentType: a.contentType,
            })),
          }
        : {}),
      envelope: {
        from: fromAddress,
        to: [...to, ...cc, ...bcc],
      },
      headers: {
        'MIME-Version': '1.0',
        'Auto-Submitted': 'auto-generated',
        'X-Auto-Response-Suppress': 'OOF, AutoReply',
      },
      messageId: `<${Date.now()}.${Math.random().toString(36).slice(2)}@${fromDomain}>`,
    });
  }
}
