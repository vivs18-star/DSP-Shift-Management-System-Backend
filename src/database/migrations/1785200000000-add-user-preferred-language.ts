import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPreferredLanguage1785200000000 implements MigrationInterface {
  name = 'AddUserPreferredLanguage1785200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "preferred_language" varchar(5) NOT NULL DEFAULT 'en'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "preferred_language"
    `);
  }
}
