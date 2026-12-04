import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropMedicationLogPhotos1786500000006 implements MigrationInterface {
  name = 'DropMedicationLogPhotos1786500000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_medication_log_photos_patient_date"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "medication_log_photos"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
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
        "uploaded_by_phone" character varying(50) NULL,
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
}
