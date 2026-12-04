/**
 * Local end-to-end test: create a real offer token + email Yes/No links.
 * Usage: npx ts-node -r tsconfig-paths/register ./src/scripts/send-dsp-match-offer-test.ts [email] [count]
 */
import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { DataSource } from 'typeorm';
import { configStore } from '@config/app.config';
import { mailConfig } from '@config/mail.config';
import { generateDataSourceOptions } from '@config/type-orm/type-orm.config';
import { IMailOptions } from '@common/types';
import { AppLogger } from '@common/logger/app.logger';
import { MailService } from '@shared/mail/mail.service';
import { mailTransportProvider } from '@shared/mail/mail.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [configStore],
      isGlobal: true,
    }),
    MailerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const opts = config.get<IMailOptions>('mail');
        return { ...mailConfig(opts) };
      },
    }),
  ],
  providers: [
    mailTransportProvider,
    MailService,
    {
      provide: AppLogger,
      useFactory: () => new AppLogger('MailService'),
    },
  ],
})
class DspMatchOfferMailTestModule {}

async function main() {
  const to = process.argv[2]?.trim();
  if (!to) {
    throw new Error(
      'Usage: send-dsp-match-offer-test.ts <recipient-email> [count]',
    );
  }
  const matchCount = Number(process.argv[3] ?? 3);
  const frontendBase =
    process.env.FRONTEND_URL?.replace(/\/$/, '') ||
    process.env.FRONTEND_BASE_URL?.replace(/\/$/, '') ||
    'http://localhost:5173';

  const ds = new DataSource(generateDataSourceOptions());
  await ds.initialize();

  try {
    // Prefer the DSP whose email matches the inbox we are mailing, so Yes
    // updates the same Edit DSP screen you are looking at.
    const dspRows: Array<{
      id: string;
      org_id: string;
      first_name: string;
    }> = await ds.query(
      `
      SELECT u.id, ou.org_id, u.first_name
      FROM users u
      JOIN roles r ON r.id = u.role_id
      JOIN org_users ou ON ou.user_id = u.id
      WHERE r.slug = 'DSP'
        AND u.deleted_at IS NULL
        AND lower(u.email) = lower($1)
      LIMIT 1
      `,
      [to],
    );
    let dsp = dspRows[0];
    if (!dsp) {
      const fallback: Array<{
        id: string;
        org_id: string;
        first_name: string;
      }> = await ds.query(
        `
        SELECT u.id, COALESCE(p.org_id, ou.org_id) AS org_id, u.first_name
        FROM users u
        JOIN roles r ON r.id = u.role_id
        LEFT JOIN dsp_care_profiles p ON p.user_id = u.id
        LEFT JOIN org_users ou ON ou.user_id = u.id
        WHERE r.slug = 'DSP' AND u.deleted_at IS NULL
          AND COALESCE(p.org_id, ou.org_id) IS NOT NULL
        ORDER BY u.updated_at DESC NULLS LAST
        LIMIT 1
        `,
      );
      dsp = fallback[0];
    }
    if (!dsp) {
      throw new Error('No DSP with org membership found for local offer test');
    }

    // Ensure care profile exists (Edit DSP checkbox reads this row).
    await ds.query(
      `
      INSERT INTO dsp_care_profiles (org_id, user_id, accepting_new_clients)
      VALUES ($1, $2, false)
      ON CONFLICT (user_id) DO UPDATE
        SET accepting_new_clients = false,
            updated_at = NOW()
      `,
      [dsp.org_id, dsp.id],
    );

    const periodOn = new Date().toISOString().slice(0, 10);
    await ds.query(
      `DELETE FROM dsp_match_offer_tokens
       WHERE dsp_user_id = $1 AND period_on = $2`,
      [dsp.id, periodOn],
    );

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + 14);

    await ds.query(
      `INSERT INTO dsp_match_offer_tokens
        (org_id, dsp_user_id, token_hash, match_count, period_on, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        dsp.org_id,
        dsp.id,
        tokenHash,
        Number.isFinite(matchCount) ? matchCount : 3,
        periodOn,
        expiresAt.toISOString(),
      ],
    );

    const offerUrl = `${frontendBase}/dsp-match-offer/${rawToken}`;

    const app = await NestFactory.createApplicationContext(
      DspMatchOfferMailTestModule,
      { logger: ['error', 'warn', 'log'] },
    );
    try {
      const mail = app.get(MailService);
      await mail.sendDspMatchOfferMail({
        to,
        firstName: dsp.first_name || 'Uttam',
        matchCount: Number.isFinite(matchCount) ? matchCount : 3,
        offerUrl,
      });

      console.log(
        JSON.stringify(
          {
            sentTo: to,
            dspUserId: dsp.id,
            offerUrl,
            note: 'Token is stored in DB; open link and click Yes/No while API is on :3010',
          },
          null,
          2,
        ),
      );
    } finally {
      await app.close();
    }
  } finally {
    await ds.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
