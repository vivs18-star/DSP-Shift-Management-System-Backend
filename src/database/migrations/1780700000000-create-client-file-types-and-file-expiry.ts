import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientFileTypesAndFileExpiry1780700000000 implements MigrationInterface {
  name = 'CreateClientFileTypesAndFileExpiry1780700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_file_types" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(120) NOT NULL,
        "effective_date" date NOT NULL,
        "expiration_date" date,
        "is_required" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "sort_order" integer NOT NULL DEFAULT 0,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_client_file_types" PRIMARY KEY ("id"),
        CONSTRAINT "FK_client_file_types_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_client_file_types_dates" CHECK ("expiration_date" IS NULL OR "expiration_date" >= "effective_date")
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_client_file_types_org" ON "client_file_types" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_client_file_types_org_active" ON "client_file_types" ("org_id", "is_active") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_client_file_types_org_name_active" ON "client_file_types" ("org_id", LOWER("name")) WHERE "deleted_at" IS NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "client_file_type_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "expires_at" date`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM information_schema.table_constraints
          WHERE constraint_name = 'FK_files_client_file_type_id'
            AND table_name = 'files'
        ) THEN
          ALTER TABLE "files"
          ADD CONSTRAINT "FK_files_client_file_type_id"
          FOREIGN KEY ("client_file_type_id")
          REFERENCES "client_file_types"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_files_client_file_type_id" ON "files" ("client_file_type_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_files_org_expires_at" ON "files" ("org_id", "expires_at") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_files_org_expires_at"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_files_client_file_type_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP CONSTRAINT IF EXISTS "FK_files_client_file_type_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" DROP COLUMN IF EXISTS "client_file_type_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_client_file_types_org_name_active"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_file_types_org_active"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_client_file_types_org"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "client_file_types"`);
  }
}
