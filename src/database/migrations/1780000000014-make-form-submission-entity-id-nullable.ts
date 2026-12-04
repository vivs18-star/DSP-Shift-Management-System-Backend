import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeFormSubmissionEntityIdNullable1780000000011 implements MigrationInterface {
  name = 'MakeFormSubmissionEntityIdNullable1780000000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_name = 'form_submissions' AND column_name = 'entity_id'`,
    );
    if (exists.length === 0) return;

    await queryRunner.query(
      `ALTER TABLE "form_submissions" ALTER COLUMN "entity_id" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "form_submissions" ALTER COLUMN "entity_id" SET NOT NULL`,
    );
  }
}
