import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAnnouncementRequireAcknowledgement1787000000000 implements MigrationInterface {
  name = 'AddAnnouncementRequireAcknowledgement1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD COLUMN IF NOT EXISTS "require_acknowledgement" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement_reads" ADD COLUMN IF NOT EXISTS "acknowledged_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "announcement_reads" DROP COLUMN IF EXISTS "acknowledged_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcements" DROP COLUMN IF EXISTS "require_acknowledgement"`,
    );
  }
}
