import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftSchedulingTables1783000000000 implements MigrationInterface {
  name = 'CreateShiftSchedulingTables1783000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shift_schedules" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "client_id" uuid NOT NULL,
        "start_time" time NOT NULL,
        "end_time" time NOT NULL,
        "recurrence" jsonb NOT NULL,
        "service_type" varchar(100),
        "notes" text,
        "status" varchar(20) NOT NULL DEFAULT 'ACTIVE',
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shift_schedules" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_schedules_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_shift_schedules_client" FOREIGN KEY ("client_id")
          REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_shift_schedules_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shift_schedule_slots" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "schedule_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "slot_order" smallint NOT NULL,
        CONSTRAINT "PK_shift_schedule_slots" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_schedule_slots_schedule" FOREIGN KEY ("schedule_id")
          REFERENCES "shift_schedules"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_shift_schedule_slots_dsp" FOREIGN KEY ("dsp_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_shift_schedule_slots_order" UNIQUE ("schedule_id", "slot_order"),
        CONSTRAINT "UQ_shift_schedule_slots_dsp" UNIQUE ("schedule_id", "dsp_id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shift_schedule_exceptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "schedule_id" uuid NOT NULL,
        "occurrence_date" date NOT NULL,
        "type" varchar(20) NOT NULL,
        "new_start_at" timestamptz,
        "new_end_at" timestamptz,
        "reason" text,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shift_schedule_exceptions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_schedule_exceptions_schedule" FOREIGN KEY ("schedule_id")
          REFERENCES "shift_schedules"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_shift_schedule_exceptions_date" UNIQUE ("schedule_id", "occurrence_date")
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "visits"
        ADD COLUMN IF NOT EXISTS "schedule_id" uuid,
        ADD COLUMN IF NOT EXISTS "occurrence_date" date,
        ADD COLUMN IF NOT EXISTS "schedule_slot_order" smallint
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "visits"
          ADD CONSTRAINT "FK_visits_schedule"
          FOREIGN KEY ("schedule_id") REFERENCES "shift_schedules"("id")
          ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_visits_schedule_occurrence_slot"
        ON "visits" ("schedule_id", "occurrence_date", "schedule_slot_order")
        WHERE "schedule_id" IS NOT NULL AND "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_visits_schedule_id"
        ON "visits" ("schedule_id")
        WHERE "schedule_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_shift_schedules_org_client"
        ON "shift_schedules" ("org_id", "client_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shift_schedules_org_client"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_visits_schedule_id"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_visits_schedule_occurrence_slot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP CONSTRAINT IF EXISTS "FK_visits_schedule"`,
    );
    await queryRunner.query(`
      ALTER TABLE "visits"
        DROP COLUMN IF EXISTS "schedule_slot_order",
        DROP COLUMN IF EXISTS "occurrence_date",
        DROP COLUMN IF EXISTS "schedule_id"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "shift_schedule_exceptions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shift_schedule_slots"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shift_schedules"`);
  }
}
