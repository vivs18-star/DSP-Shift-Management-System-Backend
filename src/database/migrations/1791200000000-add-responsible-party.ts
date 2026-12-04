import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddResponsibleParty1791200000000 implements MigrationInterface {
  name = 'AddResponsibleParty1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "roles" ("name", "slug", "is_system", "category")
       SELECT 'Responsible Party', 'RESPONSIBLE_PARTY', true, 'SYSTEM'
       WHERE NOT EXISTS (
         SELECT 1 FROM "roles" WHERE "slug" = 'RESPONSIBLE_PARTY'
       )`,
    );

    await queryRunner.query(
      `UPDATE "roles"
       SET "is_system" = true, "category" = 'SYSTEM'
       WHERE "slug" = 'RESPONSIBLE_PARTY'`,
    );

    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "address" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "city" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "zip_code" character varying`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "responsible_party_patient" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "patient_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "access_to_sensitive_information" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "deleted_by" uuid,
        CONSTRAINT "PK_responsible_party_patient" PRIMARY KEY ("id"),
        CONSTRAINT "FK_rpp_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_rpp_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_rpp_patient_id"
       ON "responsible_party_patient" ("patient_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_rpp_user_id"
       ON "responsible_party_patient" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_rpp_patient_user_active"
       ON "responsible_party_patient" ("patient_id", "user_id")
       WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_rpp_patient_user_active"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_rpp_user_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_rpp_patient_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "responsible_party_patient"`);

    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "zip_code"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "city"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "address"`,
    );

    await queryRunner.query(
      `DELETE FROM "roles" WHERE "slug" = 'RESPONSIBLE_PARTY'`,
    );
  }
}
