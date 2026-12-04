import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCarePlanRenewalSettingsAndActionItemContext1781900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS care_plan_renewal_enabled BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS care_plan_renewal_days INT,
        ADD COLUMN IF NOT EXISTS care_plan_renewal_check_time VARCHAR(5)
    `);

    await queryRunner.query(`
      ALTER TABLE action_items
        ADD COLUMN IF NOT EXISTS context JSONB
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE action_items
        DROP COLUMN IF EXISTS context
    `);

    await queryRunner.query(`
      ALTER TABLE organizations
        DROP COLUMN IF EXISTS care_plan_renewal_check_time,
        DROP COLUMN IF EXISTS care_plan_renewal_days,
        DROP COLUMN IF EXISTS care_plan_renewal_enabled
    `);
  }
}
