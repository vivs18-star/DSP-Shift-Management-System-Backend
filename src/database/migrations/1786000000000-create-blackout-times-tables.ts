import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBlackoutTimesTables1786000000000 implements MigrationInterface {
  name = 'CreateBlackoutTimesTables1786000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "blackout_times" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "reason" text NOT NULL,
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        "days_of_week" jsonb NOT NULL DEFAULT '[]',
        "start_time" time NOT NULL,
        "end_time" time NOT NULL,
        "apply_to_all_clients" boolean NOT NULL DEFAULT true,
        "client_ids" jsonb NOT NULL DEFAULT '[]',
        "counties" jsonb NOT NULL DEFAULT '[]',
        "cities" jsonb NOT NULL DEFAULT '[]',
        "schools" jsonb NOT NULL DEFAULT '[]',
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_blackout_times" PRIMARY KEY ("id"),
        CONSTRAINT "FK_blackout_times_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_blackout_times_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_blackout_times_updated_by" FOREIGN KEY ("updated_by")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_blackout_times_org_active"
      ON "blackout_times" ("org_id", "is_active")
      WHERE "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "blackout_exception_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "blackout_id" uuid NOT NULL,
        "client_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "explanation" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "denial_reason" text,
        "visit_id" uuid,
        "consumed_at" timestamptz,
        "resolve_token" varchar(64) NOT NULL,
        "token_expires_at" timestamptz NOT NULL,
        "resolved_by" uuid,
        "resolved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_blackout_exception_requests" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_blackout_exception_resolve_token" UNIQUE ("resolve_token"),
        CONSTRAINT "FK_blackout_exception_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_blackout_exception_blackout" FOREIGN KEY ("blackout_id")
          REFERENCES "blackout_times"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_blackout_exception_client" FOREIGN KEY ("client_id")
          REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_blackout_exception_dsp" FOREIGN KEY ("dsp_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_blackout_exception_visit" FOREIGN KEY ("visit_id")
          REFERENCES "visits"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_blackout_exception_resolved_by" FOREIGN KEY ("resolved_by")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_blackout_exception_org_status"
      ON "blackout_exception_requests" ("org_id", "status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_blackout_exception_dsp_client"
      ON "blackout_exception_requests" ("dsp_id", "client_id", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "blackout_exception_requests"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "blackout_times"`);
  }
}
