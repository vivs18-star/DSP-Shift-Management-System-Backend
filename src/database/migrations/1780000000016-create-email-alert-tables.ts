import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmailAlertTables1780000000013 implements MigrationInterface {
  name = 'CreateEmailAlertTables1780000000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_alert_configs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "template_id" uuid,
        "subject" character varying(200) NOT NULL,
        "body" text NOT NULL,
        "manual_user_ids" uuid[] NOT NULL DEFAULT '{}',
        "manual_role_ids" uuid[] NOT NULL DEFAULT '{}',
        "is_active" boolean NOT NULL DEFAULT false,
        "frequency_type" character varying(30) NOT NULL DEFAULT 'RECURRING',
        "frequency_config" jsonb NOT NULL DEFAULT '{}',
        "last_executed_at" TIMESTAMP,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_email_alert_configs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_email_alert_configs_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_alert_delivery_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "email_alert_config_id" uuid NOT NULL,
        "org_id" uuid NOT NULL,
        "user_id" uuid,
        "email" character varying(150) NOT NULL,
        "status" character varying(30) NOT NULL DEFAULT 'PENDING',
        "error_message" text,
        "scheduled_for" TIMESTAMP,
        "sent_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_alert_delivery_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_email_alert_delivery_logs_config" FOREIGN KEY ("email_alert_config_id") REFERENCES "email_alert_configs"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_email_alert_delivery_logs_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_email_alert_configs_org_active" ON "email_alert_configs" ("org_id", "is_active")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_email_alert_delivery_logs_config_status" ON "email_alert_delivery_logs" ("email_alert_config_id", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_email_alert_delivery_logs_config_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_email_alert_configs_org_active"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "email_alert_delivery_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "email_alert_configs"`);
  }
}
