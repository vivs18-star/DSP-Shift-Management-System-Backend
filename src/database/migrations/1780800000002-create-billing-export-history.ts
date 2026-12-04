import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBillingExportHistory1780800000000 implements MigrationInterface {
  name = 'CreateBillingExportHistory1780800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "billing_exports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "exported_by" uuid,
        "exported_at" TIMESTAMP NOT NULL DEFAULT now(),
        "filters_json" jsonb,
        "row_count" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billing_exports" PRIMARY KEY ("id"),
        CONSTRAINT "FK_billing_exports_org_id" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_billing_exports_exported_by" FOREIGN KEY ("exported_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "billing_export_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "billing_export_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "exported_at" TIMESTAMP NOT NULL DEFAULT now(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billing_export_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_billing_export_items_export_id" FOREIGN KEY ("billing_export_id") REFERENCES "billing_exports"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_billing_export_items_visit_id" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_billing_exports_org_exported_at" ON "billing_exports" ("org_id", "exported_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_billing_export_items_visit_id" ON "billing_export_items" ("visit_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_billing_export_items_export_id" ON "billing_export_items" ("billing_export_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_billing_export_items_export_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_billing_export_items_visit_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_billing_exports_org_exported_at"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "billing_export_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "billing_exports"`);
  }
}
