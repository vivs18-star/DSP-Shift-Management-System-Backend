import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Upgrades databases that ran the original 1780000000017 migration (folders in
 * system_configs) to the dedicated form_folders table. Safe to run even if the
 * rewritten 0017 already created form_folders — all steps are idempotent.
 */
export class MigrateFormFoldersTable1780000000018 implements MigrationInterface {
  name = 'MigrateFormFoldersTable1780000000018';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "form_folders" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" varchar(100) NOT NULL,
        "parent_id" uuid NULL,
        "depth" smallint NOT NULL,
        "role_ids" uuid[] NOT NULL DEFAULT '{}',
        "is_system" boolean NOT NULL DEFAULT false,
        "sort_order" int NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now(),
        "created_by" uuid NULL,
        CONSTRAINT "PK_form_folders" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_form_folders_depth" CHECK ("depth" >= 1 AND "depth" <= 3),
        CONSTRAINT "FK_form_folders_parent"
          FOREIGN KEY ("parent_id") REFERENCES "form_folders"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_folders_org_parent"
      ON "form_folders" ("org_id", "parent_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_folders_role_ids"
      ON "form_folders" USING GIN ("role_ids")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_folders_org_active"
      ON "form_folders" ("org_id", "is_active")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_form_folders_org_parent_name"
      ON "form_folders" (
        "org_id",
        COALESCE("parent_id", '00000000-0000-0000-0000-000000000000'::uuid),
        "name"
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ADD COLUMN IF NOT EXISTS "folder_id" uuid NULL
    `);

    // role_ids may still exist from the original 0017 migration.
    await queryRunner.query(`
      ALTER TABLE "system_configs"
      ADD COLUMN IF NOT EXISTS "role_ids" uuid[] NOT NULL DEFAULT '{}'::uuid[]
    `);

    // Legacy folders lived in system_configs with category FORM_FOLDER.
    await queryRunner.query(`
      INSERT INTO "form_folders" (
        "id",
        "org_id",
        "name",
        "parent_id",
        "depth",
        "role_ids",
        "is_system",
        "sort_order",
        "is_active",
        "created_at",
        "updated_at",
        "created_by"
      )
      SELECT
        sc."id",
        sc."org_id",
        sc."label",
        NULL,
        1,
        COALESCE(sc."role_ids", '{}'::uuid[]),
        sc."is_system",
        sc."sort_order",
        sc."is_active",
        sc."created_at",
        sc."updated_at",
        NULL
      FROM "system_configs" sc
      WHERE sc."category" = 'FORM_FOLDER'
        AND sc."deleted_at" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "form_folders" ff WHERE ff."id" = sc."id"
        )
      ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "form_folders" (
        "org_id",
        "name",
        "parent_id",
        "depth",
        "role_ids",
        "is_system",
        "sort_order",
        "is_active"
      )
      SELECT
        org."id",
        'General',
        NULL,
        1,
        COALESCE((SELECT array_agg("id") FROM "roles"), '{}'::uuid[]),
        true,
        0,
        true
      FROM "organizations" org
      WHERE NOT EXISTS (
        SELECT 1
        FROM "form_folders" folder
        WHERE folder."org_id" = org."id"
          AND folder."name" = 'General'
          AND folder."parent_id" IS NULL
          AND folder."is_system" = true
      )
    `);

    // Point templates at the org General folder when folder_id is missing or stale.
    await queryRunner.query(`
      UPDATE "form_templates" template
      SET "folder_id" = folder."id"
      FROM "form_folders" folder
      WHERE template."folder_id" IS NULL
        AND folder."org_id" = template."org_id"
        AND folder."name" = 'General'
        AND folder."parent_id" IS NULL
        AND folder."is_system" = true
    `);

    await queryRunner.query(`
      UPDATE "form_templates" template
      SET "folder_id" = folder."id"
      FROM "form_folders" folder
      WHERE template."folder_id" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "form_folders" ff WHERE ff."id" = template."folder_id"
        )
        AND folder."org_id" = template."org_id"
        AND folder."name" = 'General'
        AND folder."parent_id" IS NULL
        AND folder."is_system" = true
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM "form_templates" WHERE "folder_id" IS NULL
        ) THEN
          ALTER TABLE "form_templates"
          ALTER COLUMN "folder_id" SET NOT NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'FK_form_templates_folder_id'
        ) THEN
          ALTER TABLE "form_templates"
          ADD CONSTRAINT "FK_form_templates_folder_id"
          FOREIGN KEY ("folder_id") REFERENCES "form_folders"("id");
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DELETE FROM "system_configs"
      WHERE "category" = 'FORM_FOLDER'
    `);

    await queryRunner.query(`
      ALTER TABLE "system_configs"
      DROP COLUMN IF EXISTS "role_ids"
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_system_configs_role_ids"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "system_configs"
      ADD COLUMN IF NOT EXISTS "role_ids" uuid[] NOT NULL DEFAULT '{}'::uuid[]
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_system_configs_role_ids"
      ON "system_configs" USING GIN ("role_ids")
    `);

    await queryRunner.query(`
      INSERT INTO "system_configs" (
        "id",
        "org_id",
        "category",
        "label",
        "is_system",
        "is_active",
        "role_ids",
        "sort_order",
        "created_at",
        "updated_at"
      )
      SELECT
        "id",
        "org_id",
        'FORM_FOLDER',
        "name",
        "is_system",
        "is_active",
        "role_ids",
        "sort_order",
        "created_at",
        "updated_at"
      FROM "form_folders"
      ON CONFLICT ("org_id", "category", "label") DO NOTHING
    `);

    await queryRunner.query(`
      ALTER TABLE "form_templates"
      DROP CONSTRAINT IF EXISTS "FK_form_templates_folder_id"
    `);

    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ALTER COLUMN "folder_id" DROP NOT NULL
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS "form_folders" CASCADE`);
  }
}
