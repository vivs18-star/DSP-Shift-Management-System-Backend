import { MailerModule, MailerService } from '@nestjs-modules/mailer';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Module, Provider } from '@nestjs/common';
import { IMailOptions } from '@common/types';
import { AppLogger } from '@common/logger/app.logger';
import { mailConfig } from '@config/mail.config';
import { resolveMailProviderConfig } from '@config/mail-provider.config';
import { MailService } from './mail.service';
import { MAIL_TRANSPORT } from './transports/mail-transport.interface';
import { createMailTransport } from './transports/mail-transport.factory';

/**
 * Selects the outbound transport from MAIL_PROVIDER (`smtp` default, or
 * `graph`). Config is validated here, so a misconfigured `graph` setup fails
 * at startup rather than on the first email.
 */
export const mailTransportProvider: Provider = {
  provide: MAIL_TRANSPORT,
  inject: [MailerService, AppLogger],
  useFactory: (mailerService: MailerService, logger: AppLogger) =>
    createMailTransport(resolveMailProviderConfig(), mailerService, logger),
};

@Module({
  imports: [
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const opts = config.get<IMailOptions>('mail');
        return {
          ...mailConfig(opts),
        };
      },
    }),
  ],
  providers: [mailTransportProvider, MailService],
  exports: [MailService],
})
export class MailModule {}
