import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAnnouncementImageAndExpiresAt1786100000000 implements MigrationInterface {
  name = 'AddAnnouncementImageAndExpiresAt1786100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD COLUMN IF NOT EXISTS "image_file_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_announcements_expires_at" ON "announcements" ("expires_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_announcements_expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcements" DROP COLUMN IF EXISTS "expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcements" DROP COLUMN IF EXISTS "image_file_id"`,
    );
  }
}
