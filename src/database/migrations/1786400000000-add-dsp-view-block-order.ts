import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDspViewBlockOrder1786400000000 implements MigrationInterface {
  name = 'AddDspViewBlockOrder1786400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
        ADD COLUMN IF NOT EXISTS "dsp_view_block_order" jsonb NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
        DROP COLUMN IF EXISTS "dsp_view_block_order"
    `);
  }
}
