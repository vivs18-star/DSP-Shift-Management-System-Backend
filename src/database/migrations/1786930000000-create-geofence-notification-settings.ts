import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGeofenceNotificationSettings1786930000000 implements MigrationInterface {
  name = 'CreateGeofenceNotificationSettings1786930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "geofence_notification_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "dsp_ids" uuid[] NOT NULL DEFAULT '{}',
        "user_ids" uuid[] NOT NULL DEFAULT '{}',
        "group_ids" uuid[] NOT NULL DEFAULT '{}',
        "channels" character varying[] NOT NULL DEFAULT '{EMAIL}',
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
        CONSTRAINT "PK_geofence_notification_settings" PRIMARY KEY ("id"),
        CONSTRAINT "FK_geofence_notification_settings_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_geofence_notification_settings_org_active"
      ON "geofence_notification_settings" ("org_id")
      WHERE "deleted_at" IS NULL AND "is_active" = true
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "geofence_notification_delivery_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "setting_id" uuid NOT NULL,
        "visit_id" uuid,
        "recipient_user_id" uuid NOT NULL,
        "channel" character varying(16) NOT NULL,
        "sent_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_geofence_notification_delivery_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_geofence_notification_delivery_logs_setting"
          FOREIGN KEY ("setting_id") REFERENCES "geofence_notification_settings"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_geofence_notification_delivery_lookup"
      ON "geofence_notification_delivery_logs" ("setting_id", "recipient_user_id", "channel", "sent_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_geofence_notification_delivery_lookup"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "geofence_notification_delivery_logs"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_geofence_notification_settings_org_active"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "geofence_notification_settings"`,
    );
  }
}
