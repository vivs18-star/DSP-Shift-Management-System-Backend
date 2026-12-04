import { MigrationInterface, QueryRunner } from 'typeorm';

export class PatientClientAdminFields1776400000000 implements MigrationInterface {
  name = 'PatientClientAdminFields1776400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasStatus = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'patients' AND column_name = 'status'`,
    );
    if (!hasStatus.length) {
      await queryRunner.query(
        `ALTER TABLE "patients" ADD "status" character varying(50)`,
      );
    }

    const hasEvv = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'patients' AND column_name = 'evv_exception'`,
    );
    if (!hasEvv.length) {
      await queryRunner.query(
        `ALTER TABLE "patients" ADD "evv_exception" boolean NOT NULL DEFAULT false`,
      );
    }

    const hasLabels = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'patients' AND column_name = 'care_plan_labels'`,
    );
    if (!hasLabels.length) {
      await queryRunner.query(
        `ALTER TABLE "patients" ADD "care_plan_labels" jsonb`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "care_plan_labels"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "evv_exception"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN IF EXISTS "status"`,
    );
  }
}
