import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMedicationSupport1786500000004 implements MigrationInterface {
  name = 'AddMedicationSupport1786500000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "medication_support_required" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "medication_support_access_token" uuid NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "medication_support_password_hash" character varying NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "medication_support_password_updated_at" TIMESTAMPTZ NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_patients_medication_support_access_token"
      ON "patients" ("medication_support_access_token")
      WHERE "medication_support_access_token" IS NOT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "medication_support_provided" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "medication_log_entries" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "log_date" date NOT NULL,
        "medication_given" character varying(500) NOT NULL,
        "dosage_given" character varying(250) NOT NULL,
        "time_given" character varying(50) NOT NULL,
        "by_name" character varying(250) NOT NULL,
        "signer_name" character varying(250) NOT NULL,
        "signer_role" character varying(50) NOT NULL,
        "signer_phone" character varying(50) NOT NULL,
        "voided_at" TIMESTAMPTZ NULL,
        "voided_by" uuid NULL,
        "void_reason" character varying(500) NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "FK_medication_log_entries_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_medication_log_entries_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_entries_patient_date"
      ON "medication_log_entries" ("patient_id", "log_date")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_entries_org"
      ON "medication_log_entries" ("org_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "medication_log_photos" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "log_date" date NOT NULL,
        "storage_path" character varying(1024) NOT NULL,
        "original_filename" character varying(512) NOT NULL,
        "byte_size" integer NOT NULL,
        "mime_type" character varying(255) NULL,
        "uploaded_by_name" character varying(250) NOT NULL,
        "uploaded_by_role" character varying(50) NOT NULL,
        "uploaded_by_phone" character varying(50) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "FK_medication_log_photos_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_medication_log_photos_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_photos_patient_date"
      ON "medication_log_photos" ("patient_id", "log_date")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "medication_log_photos"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "medication_log_entries"`);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "medication_support_provided"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_patients_medication_support_access_token"
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "medication_support_password_updated_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "medication_support_password_hash"
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "medication_support_access_token"
    `);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "medication_support_required"
    `);
  }
}
