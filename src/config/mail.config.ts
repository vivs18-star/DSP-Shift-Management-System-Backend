import 'dotenv/config';

import { MailerOptions } from '@nestjs-modules/mailer';
import * as path from 'path';
import { IMailOptions } from '@common/types';
import { parseInt } from '@common/utils';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/adapters/handlebars.adapter';
import { DEFAULT_MAIL_SENDER_ADDRESS } from './mail-provider.config';

export const DEFAULT_SMTP_PORT = 587;
export const IMPLICIT_TLS_SMTP_PORT = 465;

/**
 * Resolves the SMTP port once, from the injected options first and then from
 * SMTP_PORT, so `secure` and `requireTLS` are always derived from the port the
 * transport actually uses.
 */
export const resolveSmtpPort = (options?: IMailOptions): number =>
  parseInt(options?.port ?? process.env?.SMTP_PORT) ?? DEFAULT_SMTP_PORT;

/**
 * Port 465 is implicit TLS (`secure: true`, and STARTTLS does not apply).
 * Every other port is STARTTLS, which we require so mail is never sent in the
 * clear.
 */
export const smtpTlsSettings = (
  port: number,
): { secure: boolean; requireTLS: boolean } => {
  const secure = port === IMPLICIT_TLS_SMTP_PORT;
  return { secure, requireTLS: !secure };
};

export const mailConfig = (options?: IMailOptions): MailerOptions => {
  const port = resolveSmtpPort(options);
  const { secure, requireTLS } = smtpTlsSettings(port);
  const mailConfiguration: MailerOptions = {
    transport: {
      host: options?.host ?? process.env.SMTP_HOST ?? 'localhost',
      port,
      secure, // true for 465 (implicit TLS), false for 587/other
      requireTLS, // force STARTTLS on non-implicit-TLS ports
      // pool: true, // Enable connection pooling
      maxConnections: 5, // Limit simultaneous connections
      maxMessages: 100, // Max emails per connection

      // ✅ REQUIRED FOR RENDER
      connectionTimeout: 60000,
      greetingTimeout: 60000,
      socketTimeout: 60000,

      tls: {
        rejectUnauthorized: false, // Help with self-signed certs or proxy issues
      },

      auth: {
        user: options?.user ?? process.env.SMTP_USER ?? 'user',
        pass: options?.password ?? process.env.SMTP_PASSWORD ?? 'password',
      },
    },
    defaults: {
      from: {
        name: 'Unity',
        address:
          options?.from ?? process.env.SMTP_FROM ?? DEFAULT_MAIL_SENDER_ADDRESS,
      },
    },
    template: {
      dir: path.join(__dirname, '/../shared/mail/templates'),
      adapter: new HandlebarsAdapter(),
      options: {
        strict: true,
      },
    },
  };

  return mailConfiguration;
};
