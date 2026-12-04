import { MigrationInterface, QueryRunner } from 'typeorm';

export class NormalizeMultiUpdateReleases1787200000003 implements MigrationInterface {
  name = 'NormalizeMultiUpdateReleases1787200000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "releases" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "version" varchar(50) NOT NULL,
        "title" varchar(200),
        "released_at" timestamptz NOT NULL,
        "published" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_releases" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_releases_version" UNIQUE ("version"),
        CONSTRAINT "FK_releases_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_releases_updated_by" FOREIGN KEY ("updated_by")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      INSERT INTO "releases"
        ("version", "title", "released_at", "published", "created_at", "updated_at")
      SELECT
        "version",
        MAX("release_title"),
        MAX("released_at"),
        BOOL_AND("published"),
        MIN("created_at"),
        MAX("updated_at")
      FROM "release_updates"
      GROUP BY "version"
    `);

    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ADD COLUMN "release_id" uuid
    `);
    await queryRunner.query(`
      UPDATE "release_updates" AS update_row
      SET "release_id" = release_row."id"
      FROM "releases" AS release_row
      WHERE release_row."version" = update_row."version"
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_release_updates_published_released_at"`,
    );
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        DROP CONSTRAINT IF EXISTS "UQ_release_updates_version_feature_key",
        DROP COLUMN "version",
        DROP COLUMN "released_at",
        DROP COLUMN "release_title",
        DROP COLUMN "published",
        ALTER COLUMN "release_id" SET NOT NULL,
        ADD CONSTRAINT "FK_release_updates_release" FOREIGN KEY ("release_id")
          REFERENCES "releases"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "UQ_release_updates_release_feature_key"
          UNIQUE ("release_id", "feature_key")
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_releases_published_released_at"
      ON "releases" ("published", "released_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_release_updates_release_sort_order"
      ON "release_updates" ("release_id", "sort_order")
    `);

    await queryRunner.query(`
      UPDATE "role_permissions" AS permission
      SET "can_delete" = true, "updated_at" = now()
      FROM "roles" AS role
      WHERE role."id" = permission."role_id"
        AND role."slug" IN ('ADMIN', 'SUPERADMIN')
        AND permission."module" = 'RELEASE_UPDATES'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ADD COLUMN "version" varchar(50),
        ADD COLUMN "released_at" timestamptz,
        ADD COLUMN "release_title" varchar(200),
        ADD COLUMN "published" boolean
    `);
    await queryRunner.query(`
      UPDATE "release_updates" AS update_row
      SET
        "version" = release_row."version",
        "released_at" = release_row."released_at",
        "release_title" = release_row."title",
        "published" = release_row."published"
      FROM "releases" AS release_row
      WHERE release_row."id" = update_row."release_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ALTER COLUMN "version" SET NOT NULL,
        ALTER COLUMN "released_at" SET NOT NULL,
        ALTER COLUMN "published" SET NOT NULL
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_release_updates_release_sort_order"`,
    );
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        DROP CONSTRAINT IF EXISTS "UQ_release_updates_release_feature_key",
        DROP CONSTRAINT IF EXISTS "FK_release_updates_release",
        DROP COLUMN "release_id",
        ADD CONSTRAINT "UQ_release_updates_version_feature_key"
          UNIQUE ("version", "feature_key")
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_releases_published_released_at"`,
    );
    await queryRunner.query(`DROP TABLE "releases"`);
    await queryRunner.query(`
      CREATE INDEX "IDX_release_updates_published_released_at"
      ON "release_updates" ("published", "released_at" DESC)
    `);

    await queryRunner.query(`
      UPDATE "role_permissions" AS permission
      SET "can_delete" = false, "updated_at" = now()
      FROM "roles" AS role
      WHERE role."id" = permission."role_id"
        AND role."slug" IN ('ADMIN', 'SUPERADMIN')
        AND permission."module" = 'RELEASE_UPDATES'
    `);
  }
}
