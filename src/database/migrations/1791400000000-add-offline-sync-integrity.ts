import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOfflineSyncIntegrity1791400000000 implements MigrationInterface {
  name = 'AddOfflineSyncIntegrity1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "client_visit_id" uuid`,
    );
    // Includes soft-deleted rows, so a retried upload of a deleted visit is not re-created.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_visits_caregiver_client_visit_id"
       ON "visits" ("caregiver_id", "client_visit_id")
       WHERE "client_visit_id" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sync_rejections" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid,
        "dsp_id" uuid,
        "client_id" uuid,
        "visit_id" uuid,
        "client_visit_id" uuid,
        "temp_id" integer,
        "visit_status" character varying(30),
        "started_at" TIMESTAMP,
        "ended_at" TIMESTAMP,
        "kind" character varying(20) NOT NULL,
        "http_status" integer,
        "error_code" character varying(50),
        "reason" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sync_rejections" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sync_rejections_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_sync_rejections_dsp"
          FOREIGN KEY ("dsp_id") REFERENCES "users"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_sync_rejections_org_created"
       ON "sync_rejections" ("org_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_sync_rejections_dsp_created"
       ON "sync_rejections" ("dsp_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_sync_rejections_client_visit_id"
       ON "sync_rejections" ("client_visit_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_sync_rejections_client_visit_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_sync_rejections_dsp_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_sync_rejections_org_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "sync_rejections"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_visits_caregiver_client_visit_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN IF EXISTS "client_visit_id"`,
    );
  }
}
