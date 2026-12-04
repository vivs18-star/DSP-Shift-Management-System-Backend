import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * MED-BUG-05: the low-hours email went out on every clock-out once a client
 * was under the threshold. One row per alert, client, threshold and month
 * records the send; the unique key makes the claim atomic across workers.
 */
export class CreateEmailAlertLowHoursSends1792800000001 implements MigrationInterface {
  name = 'CreateEmailAlertLowHoursSends1792800000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_alert_low_hours_sends" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "email_alert_config_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "month_key" character varying(7) NOT NULL,
        "threshold" character varying(32) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_alert_low_hours_sends" PRIMARY KEY ("id"),
        CONSTRAINT "FK_email_alert_low_hours_sends_config"
          FOREIGN KEY ("email_alert_config_id")
          REFERENCES "email_alert_configs"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_email_alert_low_hours_sends_once"
      ON "email_alert_low_hours_sends"
        ("email_alert_config_id", "patient_id", "month_key", "threshold")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "email_alert_low_hours_sends"`,
    );
  }
}
