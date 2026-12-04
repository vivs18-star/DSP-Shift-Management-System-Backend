import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRemainingHoursAlertSettings1787200000000 implements MigrationInterface {
  name = 'CreateRemainingHoursAlertSettings1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "remaining_hours_alert_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "warning_thresholds" numeric(10,2)[] NOT NULL DEFAULT '{}',
        "channels" character varying[] NOT NULL DEFAULT '{IN_APP}',
        "frequency_kind" character varying(32) NOT NULL DEFAULT 'ONCE_PER_SHIFT',
        "interval_hours" integer,
        "times_per_day" integer,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_remaining_hours_alert_settings" PRIMARY KEY ("id"),
        CONSTRAINT "FK_remaining_hours_alert_settings_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_remaining_hours_alert_settings_org_active"
      ON "remaining_hours_alert_settings" ("org_id")
      WHERE "deleted_at" IS NULL AND "is_active" = true
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "remaining_hours_alert_delivery_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "setting_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "threshold_hours" numeric(10,2) NOT NULL,
        "month_key" character varying(7) NOT NULL,
        "visit_id" uuid,
        "recipient_user_id" uuid NOT NULL,
        "channel" character varying(16) NOT NULL,
        "remaining_hours_at_send" numeric(10,2) NOT NULL,
        "sent_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_remaining_hours_alert_delivery_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_remaining_hours_alert_delivery_logs_setting"
          FOREIGN KEY ("setting_id") REFERENCES "remaining_hours_alert_settings"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_remaining_hours_alert_delivery_lookup"
      ON "remaining_hours_alert_delivery_logs" ("setting_id", "patient_id", "threshold_hours", "recipient_user_id", "channel", "sent_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_remaining_hours_alert_delivery_lookup"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "remaining_hours_alert_delivery_logs"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_remaining_hours_alert_settings_org_active"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "remaining_hours_alert_settings"`,
    );
  }
}
