import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSystemConfigMetadataAndCarePlanCategory1786100000002 implements MigrationInterface {
  name = 'AddSystemConfigMetadataAndCarePlanCategory1786100000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "system_configs" ADD COLUMN IF NOT EXISTS "metadata" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "system_configs" DROP COLUMN IF EXISTS "metadata"`,
    );
  }
}
