import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientRelationsCalls1786600000000 implements MigrationInterface {
  name = 'CreateClientRelationsCalls1786600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_relations_calls" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "call_date_time" timestamptz NOT NULL,
        "notes" text,
        "concerns" text,
        "recorded_by_user_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_client_relations_calls" PRIMARY KEY ("id"),
        CONSTRAINT "FK_client_relations_calls_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_relations_calls_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_relations_calls_recorded_by"
          FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_relations_calls_patient_call_date"
      ON "client_relations_calls" ("patient_id", "call_date_time" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_relations_calls_org"
      ON "client_relations_calls" ("org_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "last_call_at" timestamptz
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patients_last_call_at"
      ON "patients" ("last_call_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_patients_last_call_at"`);
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "last_call_at"
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_relations_calls_org"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_relations_calls_patient_call_date"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "client_relations_calls"`);
  }
}
