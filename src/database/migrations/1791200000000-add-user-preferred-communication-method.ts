import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPreferredCommunicationMethod1791200000000 implements MigrationInterface {
  name = 'AddUserPreferredCommunicationMethod1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "preferred_communication_method" varchar(20) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "preferred_communication_method"
    `);
  }
}
