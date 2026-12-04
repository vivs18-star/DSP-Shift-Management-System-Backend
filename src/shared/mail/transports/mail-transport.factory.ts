import type { MailerService } from '@nestjs-modules/mailer';
import type { AppLogger } from '@common/logger/app.logger';
import type { MailProviderConfig } from '@config/mail-provider.config';
import { GraphMailTransport } from './graph-mail.transport';
import type { MailTransport } from './mail-transport.interface';
import { SmtpMailTransport } from './smtp-mail.transport';

/** Picks the outbound transport from the resolved MAIL_PROVIDER config. */
export function createMailTransport(
  config: MailProviderConfig,
  mailerService: Pick<MailerService, 'sendMail'>,
  logger: Pick<AppLogger, 'error'>,
): MailTransport {
  if (config.provider === 'graph') {
    return new GraphMailTransport(config, logger);
  }
  return new SmtpMailTransport(mailerService, config);
}
