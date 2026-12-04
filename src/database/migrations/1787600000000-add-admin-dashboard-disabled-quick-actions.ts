import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAdminDashboardDisabledQuickActions1787600000000 implements MigrationInterface {
  name = 'AddAdminDashboardDisabledQuickActions1787600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "admin_dashboard_layouts"
      ADD COLUMN IF NOT EXISTS "disabled_quick_action_paths" jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "admin_dashboard_layouts"
      DROP COLUMN IF EXISTS "disabled_quick_action_paths"
    `);
  }
}
