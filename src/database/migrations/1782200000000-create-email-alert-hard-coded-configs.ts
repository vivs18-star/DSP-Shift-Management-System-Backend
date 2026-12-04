import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmailAlertHardCodedConfigs1782200000000 implements MigrationInterface {
  name = 'CreateEmailAlertHardCodedConfigs1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "email_alert_hard_coded_configs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "alert_key" character varying(100) NOT NULL,
        "manual_user_ids" uuid[] NOT NULL DEFAULT '{}',
        "is_active" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_alert_hard_coded_configs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_email_alert_hard_coded_configs_org_key" UNIQUE ("org_id", "alert_key"),
        CONSTRAINT "FK_email_alert_hard_coded_configs_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "email_alert_hard_coded_configs"`,
    );
  }
}
