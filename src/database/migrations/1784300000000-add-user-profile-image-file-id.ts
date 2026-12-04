import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserProfileImageFileId1784300000000 implements MigrationInterface {
  name = 'AddUserProfileImageFileId1784300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "profile_image_file_id" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "profile_image_file_id"`,
    );
  }
}
