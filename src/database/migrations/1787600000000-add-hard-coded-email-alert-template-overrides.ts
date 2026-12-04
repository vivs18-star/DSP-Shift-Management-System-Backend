import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHardCodedEmailAlertTemplateOverrides1787600000000 implements MigrationInterface {
  name = 'AddHardCodedEmailAlertTemplateOverrides1787600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_alert_hard_coded_configs"
      ADD COLUMN IF NOT EXISTS "subject" character varying(200),
      ADD COLUMN IF NOT EXISTS "body" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_alert_hard_coded_configs"
      DROP COLUMN IF EXISTS "body",
      DROP COLUMN IF EXISTS "subject"
    `);
  }
}
