import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds soft-delete columns to patient–DSP and patient–coordinator junction tables.
 * caregiver_patient: adds surrogate PK `id` so (patient_id, user_id) can repeat after unlink.
 */
export class JunctionTablesSoftDelete1776600000000 implements MigrationInterface {
  name = 'JunctionTablesSoftDelete1776600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---------- care_coordinator_patients ----------
    const ccpHasDeletedAt = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'care_coordinator_patients' AND column_name = 'deleted_at'`,
    );
    if (ccpHasDeletedAt.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "care_coordinator_patients" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
      );
      await queryRunner.query(
        `ALTER TABLE "care_coordinator_patients" ADD "deleted_by" uuid REFERENCES "users"("id") ON DELETE SET NULL`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_ccp_deleted_at" ON "care_coordinator_patients" ("deleted_at")`,
      );
      await queryRunner.query(
        `ALTER TABLE "care_coordinator_patients" DROP CONSTRAINT IF EXISTS "UQ_ccp_coordinator_patient"`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_ccp_coordinator_patient_active" ON "care_coordinator_patients" ("care_coordinator_id", "patient_id") WHERE "deleted_at" IS NULL`,
      );
      console.log('✅ care_coordinator_patients soft-delete columns');
    }

    // ---------- caregiver_patient ----------
    const cpHasId = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caregiver_patient' AND column_name = 'id'`,
    );
    if (cpHasId.length === 0) {
      await queryRunner.query(`ALTER TABLE "caregiver_patient" ADD "id" uuid`);
      await queryRunner.query(
        `UPDATE "caregiver_patient" SET "id" = uuid_generate_v4() WHERE "id" IS NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" ALTER COLUMN "id" SET NOT NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" ALTER COLUMN "id" SET DEFAULT uuid_generate_v4()`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" DROP CONSTRAINT IF EXISTS "PK_3f73b414c038f6ec1482c382cd2"`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" ADD CONSTRAINT "PK_caregiver_patient" PRIMARY KEY ("id")`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" ADD "deleted_by" uuid REFERENCES "users"("id") ON DELETE SET NULL`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_caregiver_patient_active_pair" ON "caregiver_patient" ("patient_id", "user_id") WHERE "deleted_at" IS NULL`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_caregiver_patient_deleted_at" ON "caregiver_patient" ("deleted_at")`,
      );
      console.log('✅ caregiver_patient surrogate PK + soft-delete columns');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_caregiver_patient_active_pair"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_caregiver_patient_deleted_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" DROP COLUMN IF EXISTS "deleted_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" DROP COLUMN IF EXISTS "deleted_at"`,
    );

    const cpHasSurrogate = await queryRunner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caregiver_patient' AND column_name = 'id'`,
    );
    if (cpHasSurrogate.length > 0) {
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" DROP CONSTRAINT IF EXISTS "PK_caregiver_patient"`,
      );
      await queryRunner.query(
        `ALTER TABLE "caregiver_patient" DROP COLUMN "id"`,
      );
      await queryRunner.query(`
        ALTER TABLE "caregiver_patient"
        ADD CONSTRAINT "PK_3f73b414c038f6ec1482c382cd2" PRIMARY KEY ("patient_id", "user_id")
      `);
    }

    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_ccp_coordinator_patient_active"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_ccp_deleted_at"`);
    await queryRunner.query(
      `ALTER TABLE "care_coordinator_patients" DROP COLUMN IF EXISTS "deleted_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "care_coordinator_patients" DROP COLUMN IF EXISTS "deleted_at"`,
    );
    await queryRunner.query(`
      ALTER TABLE "care_coordinator_patients"
      ADD CONSTRAINT "UQ_ccp_coordinator_patient" UNIQUE ("care_coordinator_id", "patient_id")
    `);
  }
}
