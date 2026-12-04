import { MigrationInterface, QueryRunner } from 'typeorm';

export class RenameXpressToExpres1791000000000 implements MigrationInterface {
  name = 'RenameXpressToExpres1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'visits'
            AND column_name = 'xpress_service_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME COLUMN "xpress_service_classification" TO "eXPRES_service_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'visits'
            AND column_name = 'xpress_mileage_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME COLUMN "xpress_mileage_classification" TO "eXPRES_mileage_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'CHK_visits_xpress_service_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME CONSTRAINT "CHK_visits_xpress_service_classification"
            TO "CHK_visits_eXPRES_service_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'CHK_visits_xpress_mileage_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME CONSTRAINT "CHK_visits_xpress_mileage_classification"
            TO "CHK_visits_eXPRES_mileage_classification";
        END IF;

        IF to_regclass('public.xpress_templates') IS NOT NULL THEN
          ALTER TABLE "xpress_templates" RENAME TO "eXPRES_templates";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_xpress_templates_org'
        ) THEN
          ALTER TABLE "eXPRES_templates"
            RENAME CONSTRAINT "FK_xpress_templates_org" TO "FK_eXPRES_templates_org";
        END IF;

        IF to_regclass('public."IDX_xpress_templates_org_id"') IS NOT NULL THEN
          ALTER INDEX "IDX_xpress_templates_org_id" RENAME TO "IDX_eXPRES_templates_org_id";
        END IF;

        IF to_regclass('public.xpress_destination_mappings') IS NOT NULL THEN
          ALTER TABLE "xpress_destination_mappings" RENAME TO "eXPRES_destination_mappings";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_xpress_destination_mappings_org'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "FK_xpress_destination_mappings_org"
            TO "FK_eXPRES_destination_mappings_org";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_xpress_destination_mappings_template'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "FK_xpress_destination_mappings_template"
            TO "FK_eXPRES_destination_mappings_template";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'UQ_xpress_mapping_template_destination'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "UQ_xpress_mapping_template_destination"
            TO "UQ_eXPRES_mapping_template_destination";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'CHK_xpress_destination_mapping_value'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "CHK_xpress_destination_mapping_value"
            TO "CHK_eXPRES_destination_mapping_value";
        END IF;

        IF to_regclass('public."IDX_xpress_destination_mappings_org_template"') IS NOT NULL THEN
          ALTER INDEX "IDX_xpress_destination_mappings_org_template"
            RENAME TO "IDX_eXPRES_destination_mappings_org_template";
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      UPDATE "system_configs"
      SET "metadata" = ("metadata" - 'xpressCode')
        || jsonb_build_object('eXPRESCode', "metadata" -> 'xpressCode')
      WHERE "metadata" ? 'xpressCode'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "system_configs"
      SET "metadata" = ("metadata" - 'eXPRESCode')
        || jsonb_build_object('xpressCode', "metadata" -> 'eXPRESCode')
      WHERE "metadata" ? 'eXPRESCode'
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public."IDX_eXPRES_destination_mappings_org_template"') IS NOT NULL THEN
          ALTER INDEX "IDX_eXPRES_destination_mappings_org_template"
            RENAME TO "IDX_xpress_destination_mappings_org_template";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'CHK_eXPRES_destination_mapping_value'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "CHK_eXPRES_destination_mapping_value"
            TO "CHK_xpress_destination_mapping_value";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'UQ_eXPRES_mapping_template_destination'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "UQ_eXPRES_mapping_template_destination"
            TO "UQ_xpress_mapping_template_destination";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_eXPRES_destination_mappings_template'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "FK_eXPRES_destination_mappings_template"
            TO "FK_xpress_destination_mappings_template";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_eXPRES_destination_mappings_org'
        ) THEN
          ALTER TABLE "eXPRES_destination_mappings"
            RENAME CONSTRAINT "FK_eXPRES_destination_mappings_org"
            TO "FK_xpress_destination_mappings_org";
        END IF;

        IF to_regclass('public."eXPRES_destination_mappings"') IS NOT NULL THEN
          ALTER TABLE "eXPRES_destination_mappings" RENAME TO "xpress_destination_mappings";
        END IF;

        IF to_regclass('public."IDX_eXPRES_templates_org_id"') IS NOT NULL THEN
          ALTER INDEX "IDX_eXPRES_templates_org_id" RENAME TO "IDX_xpress_templates_org_id";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_eXPRES_templates_org'
        ) THEN
          ALTER TABLE "eXPRES_templates"
            RENAME CONSTRAINT "FK_eXPRES_templates_org" TO "FK_xpress_templates_org";
        END IF;

        IF to_regclass('public."eXPRES_templates"') IS NOT NULL THEN
          ALTER TABLE "eXPRES_templates" RENAME TO "xpress_templates";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'CHK_visits_eXPRES_mileage_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME CONSTRAINT "CHK_visits_eXPRES_mileage_classification"
            TO "CHK_visits_xpress_mileage_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'CHK_visits_eXPRES_service_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME CONSTRAINT "CHK_visits_eXPRES_service_classification"
            TO "CHK_visits_xpress_service_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'visits'
            AND column_name = 'eXPRES_mileage_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME COLUMN "eXPRES_mileage_classification" TO "xpress_mileage_classification";
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'visits'
            AND column_name = 'eXPRES_service_classification'
        ) THEN
          ALTER TABLE "visits"
            RENAME COLUMN "eXPRES_service_classification" TO "xpress_service_classification";
        END IF;
      END $$;
    `);
  }
}
