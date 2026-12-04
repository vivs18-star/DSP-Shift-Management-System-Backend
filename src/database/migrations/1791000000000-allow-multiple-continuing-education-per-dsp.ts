import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowMultipleContinuingEducationPerDsp1791000000000 implements MigrationInterface {
  name = 'AllowMultipleContinuingEducationPerDsp1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_user_continuing_education_org_dsp_active"`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_continuing_education_org_dsp" ON "user_continuing_education" ("org_id", "dsp_user_id") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_user_continuing_education_org_dsp"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_continuing_education_org_dsp_active" ON "user_continuing_education" ("org_id", "dsp_user_id") WHERE "deleted_at" IS NULL`,
    );
  }
}
