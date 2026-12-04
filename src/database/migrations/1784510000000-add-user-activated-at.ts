import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserActivatedAt1784510000000 implements MigrationInterface {
  name = 'AddUserActivatedAt1784510000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "activated_at" TIMESTAMP NULL`,
    );
    await queryRunner.query(
      `UPDATE "users" SET "activated_at" = "created_at" WHERE "status" = 'ACTIVE' AND "activated_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "activated_at"`,
    );
  }
}
