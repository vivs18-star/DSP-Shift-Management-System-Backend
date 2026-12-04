import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEmailAlertManualTagIds1780200000004 implements MigrationInterface {
  name = 'AddEmailAlertManualTagIds1780200000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_alert_configs"
      ADD COLUMN IF NOT EXISTS "manual_tag_ids" uuid[] NOT NULL DEFAULT '{}'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_alert_configs"
      DROP COLUMN IF EXISTS "manual_tag_ids"
    `);
  }
}
