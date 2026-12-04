import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInformationLeavingOrgColumn1780600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workflows"
        ADD COLUMN IF NOT EXISTS "information_leaving_org" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE "email_alert_configs"
        ADD COLUMN IF NOT EXISTS "information_leaving_org" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workflows"
        DROP COLUMN IF EXISTS "information_leaving_org"
    `);
    await queryRunner.query(`
      ALTER TABLE "email_alert_configs"
        DROP COLUMN IF EXISTS "information_leaving_org"
    `);
  }
}
