import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpresColumnLayout1791200000000 implements MigrationInterface {
  name = 'AddExpresColumnLayout1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eXPRES_templates"
      ADD COLUMN IF NOT EXISTS "column_layout" jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eXPRES_templates"
      DROP COLUMN IF EXISTS "column_layout"
    `);
  }
}
