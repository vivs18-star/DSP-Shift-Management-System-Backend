import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserGenderDateOfBirth1791900000000 implements MigrationInterface {
  name = 'AddUserGenderDateOfBirth1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS gender varchar(20) NULL,
      ADD COLUMN IF NOT EXISTS date_of_birth date NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users
      DROP COLUMN IF EXISTS date_of_birth,
      DROP COLUMN IF EXISTS gender
    `);
  }
}
