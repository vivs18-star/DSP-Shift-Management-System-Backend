import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddXpressIntegrations1787000000000 implements MigrationInterface {
  name = 'AddXpressIntegrations1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "xpress_service_classification" varchar(2),
      ADD COLUMN IF NOT EXISTS "xpress_mileage_classification" varchar(2)
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD CONSTRAINT "CHK_visits_xpress_service_classification"
        CHECK ("xpress_service_classification" IS NULL OR "xpress_service_classification" IN ('NA', 'ZC', 'ZE', 'R3', 'RB')),
      ADD CONSTRAINT "CHK_visits_xpress_mileage_classification"
        CHECK ("xpress_mileage_classification" IS NULL OR "xpress_mileage_classification" IN ('WE', 'WD'))
    `);
    await queryRunner.query(`
      CREATE TABLE "xpress_templates" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" varchar(255) NOT NULL,
        "file_name" varchar(512),
        "file_path" varchar(1024),
        "mime_type" varchar(255),
        "file_size" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "FK_xpress_templates_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_xpress_templates_org_id"
      ON "xpress_templates" ("org_id")
    `);
    await queryRunner.query(`
      CREATE TABLE "xpress_destination_mappings" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "template_id" uuid NOT NULL,
        "destination_field" varchar(255) NOT NULL,
        "external_value" varchar(2) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_xpress_destination_mappings_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_xpress_destination_mappings_template" FOREIGN KEY ("template_id")
          REFERENCES "xpress_templates"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_xpress_mapping_template_destination"
          UNIQUE ("template_id", "destination_field"),
        CONSTRAINT "CHK_xpress_destination_mapping_value"
          CHECK ("external_value" IN ('NA', 'ZC', 'ZE', 'R3', 'RB', 'WE', 'WD'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_xpress_destination_mappings_org_template"
      ON "xpress_destination_mappings" ("org_id", "template_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "xpress_destination_mappings"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "xpress_templates"');
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP CONSTRAINT IF EXISTS "CHK_visits_xpress_mileage_classification",
      DROP CONSTRAINT IF EXISTS "CHK_visits_xpress_service_classification",
      DROP COLUMN IF EXISTS "xpress_mileage_classification",
      DROP COLUMN IF EXISTS "xpress_service_classification"
    `);
  }
}
