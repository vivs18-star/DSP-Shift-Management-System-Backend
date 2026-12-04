import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAdminDashboardLayouts1787100000000 implements MigrationInterface {
  name = 'CreateAdminDashboardLayouts1787100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_dashboard_layouts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "scope" character varying(32) NOT NULL,
        "scope_key" character varying(100) NOT NULL,
        "widgets" jsonb NOT NULL,
        "updated_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_admin_dashboard_layouts" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_admin_dashboard_layouts_org_scope" UNIQUE ("org_id", "scope", "scope_key")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_admin_dashboard_layouts_org_scope"
      ON "admin_dashboard_layouts" ("org_id", "scope", "scope_key")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_admin_dashboard_layouts_org_scope"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "admin_dashboard_layouts"
    `);
  }
}
