import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNotificationTemplateMultiChannelCompat1780200000005 implements MigrationInterface {
  name = 'AddNotificationTemplateMultiChannelCompat1780200000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_templates"
      ADD COLUMN IF NOT EXISTS "channels" character varying(30)[] NOT NULL DEFAULT '{}'
    `);

    await queryRunner.query(`
      ALTER TABLE "notification_templates"
      ADD COLUMN IF NOT EXISTS "content_by_channel" jsonb NOT NULL DEFAULT '{}'
    `);

    await queryRunner.query(`
      UPDATE "notification_templates"
      SET "channels" = ARRAY["channel"]
      WHERE ("channels" IS NULL OR array_length("channels", 1) IS NULL)
        AND "channel" IS NOT NULL
    `);

    await queryRunner.query(`
      UPDATE "notification_templates"
      SET "content_by_channel" = jsonb_build_object(
        "channel",
        CASE
          WHEN "channel" = 'EMAIL'
            THEN jsonb_build_object('subject', "subject", 'body', "body")
          ELSE jsonb_build_object('body', "body")
        END
      )
      WHERE ("content_by_channel" IS NULL OR "content_by_channel" = '{}'::jsonb)
        AND "channel" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_notification_templates_channels_gin"
      ON "notification_templates" USING GIN ("channels")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_notification_templates_channels_gin"`,
    );
    await queryRunner.query(`
      ALTER TABLE "notification_templates"
      DROP COLUMN IF EXISTS "content_by_channel"
    `);
    await queryRunner.query(`
      ALTER TABLE "notification_templates"
      DROP COLUMN IF EXISTS "channels"
    `);
  }
}
