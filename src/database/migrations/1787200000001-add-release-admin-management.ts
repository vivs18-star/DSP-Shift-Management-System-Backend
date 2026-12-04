import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReleaseAdminManagement1787200000001 implements MigrationInterface {
  name = 'AddReleaseAdminManagement1787200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ADD COLUMN IF NOT EXISTS "video_storage_key" text,
        ADD COLUMN IF NOT EXISTS "video_original_name" varchar(255),
        ADD COLUMN IF NOT EXISTS "video_mime_type" varchar(100),
        ADD COLUMN IF NOT EXISTS "video_byte_size" bigint,
        ADD COLUMN IF NOT EXISTS "created_by" uuid,
        ADD COLUMN IF NOT EXISTS "updated_by" uuid
    `);

    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ADD CONSTRAINT "FK_release_updates_created_by"
          FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        ADD CONSTRAINT "FK_release_updates_updated_by"
          FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "release_updates"
        DROP CONSTRAINT IF EXISTS "FK_release_updates_updated_by",
        DROP CONSTRAINT IF EXISTS "FK_release_updates_created_by",
        DROP COLUMN IF EXISTS "updated_by",
        DROP COLUMN IF EXISTS "created_by",
        DROP COLUMN IF EXISTS "video_byte_size",
        DROP COLUMN IF EXISTS "video_mime_type",
        DROP COLUMN IF EXISTS "video_original_name",
        DROP COLUMN IF EXISTS "video_storage_key"
    `);
  }
}
