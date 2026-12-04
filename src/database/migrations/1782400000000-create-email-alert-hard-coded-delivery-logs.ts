import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmailAlertHardCodedDeliveryLogs1782400000000 implements MigrationInterface {
  name = 'CreateEmailAlertHardCodedDeliveryLogs1782400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_alert_hard_coded_delivery_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "alert_key" character varying(100) NOT NULL,
        "trigger_batch_id" uuid NOT NULL,
        "source_type" character varying(64),
        "source_id" uuid,
        "context" jsonb NOT NULL DEFAULT '{}',
        "user_id" uuid,
        "email" character varying(150) NOT NULL,
        "status" character varying(30) NOT NULL DEFAULT 'PENDING',
        "error_message" text,
        "sent_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_alert_hard_coded_delivery_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_email_alert_hard_coded_delivery_logs_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_email_alert_hard_coded_delivery_logs_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_hard_coded_delivery_logs_org_key"
      ON "email_alert_hard_coded_delivery_logs" ("org_id", "alert_key", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_hard_coded_delivery_logs_batch"
      ON "email_alert_hard_coded_delivery_logs" ("trigger_batch_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_hard_coded_delivery_logs_batch"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_hard_coded_delivery_logs_org_key"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "email_alert_hard_coded_delivery_logs"`,
    );
  }
}
