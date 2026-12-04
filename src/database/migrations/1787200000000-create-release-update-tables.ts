import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateReleaseUpdateTables1787200000000 implements MigrationInterface {
  name = 'CreateReleaseUpdateTables1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "release_updates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "version" varchar(50) NOT NULL,
        "feature_key" varchar(200) NOT NULL,
        "title" varchar(200) NOT NULL,
        "summary" text NOT NULL,
        "category" varchar(40) NOT NULL,
        "module" varchar(120),
        "video_url" text,
        "docs_url" text,
        "released_at" timestamptz NOT NULL,
        "release_title" varchar(200),
        "sort_order" int NOT NULL DEFAULT 0,
        "published" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_release_updates" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_release_updates_version_feature_key" UNIQUE ("version", "feature_key"),
        CONSTRAINT "CHK_release_updates_category" CHECK (
          "category" IN ('New Feature', 'Enhancement', 'Bug Fix', 'Important Update')
        )
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_release_updates_published_released_at"
      ON "release_updates" ("published", "released_at" DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "release_update_reads" (
        "release_update_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "opened_at" timestamptz NOT NULL DEFAULT now(),
        "watched_at" timestamptz,
        CONSTRAINT "PK_release_update_reads" PRIMARY KEY ("release_update_id", "user_id"),
        CONSTRAINT "FK_release_update_reads_update" FOREIGN KEY ("release_update_id")
          REFERENCES "release_updates"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_release_update_reads_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_release_update_reads_user"
      ON "release_update_reads" ("user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_release_update_reads_user"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "release_update_reads"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_release_updates_published_released_at"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "release_updates"`);
  }
}
