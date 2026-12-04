import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRemindersTables1780200000000 implements MigrationInterface {
  name = 'CreateRemindersTables1780200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reminders" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "title" character varying(150) NOT NULL,
        "body" text NOT NULL,
        "is_required" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_reminders" PRIMARY KEY ("id"),
        CONSTRAINT "FK_reminders_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_reminder_assignments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "reminder_id" uuid NOT NULL,
        "beginning_of_shift" boolean NOT NULL DEFAULT false,
        "end_of_shift" boolean NOT NULL DEFAULT false,
        "interval_hours" integer,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_client_reminder_assignments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_client_reminder_assignments_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_reminder_assignments_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_reminder_assignments_reminder" FOREIGN KEY ("reminder_id") REFERENCES "reminders"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_client_reminder_assignments_interval" CHECK ("interval_hours" IS NULL OR ("interval_hours" >= 1 AND "interval_hours" <= 12)),
        CONSTRAINT "CHK_client_reminder_assignments_frequency" CHECK ("beginning_of_shift" = true OR "end_of_shift" = true OR "interval_hours" IS NOT NULL)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reminder_acknowledgements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "reminder_id" uuid NOT NULL,
        "assignment_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "occurrence_type" character varying(30) NOT NULL,
        "occurrence_key" character varying(120) NOT NULL,
        "acknowledged_at" TIMESTAMP NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_reminder_acknowledgements" PRIMARY KEY ("id"),
        CONSTRAINT "FK_reminder_acknowledgements_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reminder_acknowledgements_reminder" FOREIGN KEY ("reminder_id") REFERENCES "reminders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reminder_acknowledgements_assignment" FOREIGN KEY ("assignment_id") REFERENCES "client_reminder_assignments"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reminder_acknowledgements_patient" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reminder_acknowledgements_visit" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reminder_acknowledgements_dsp" FOREIGN KEY ("dsp_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_reminders_org_active" ON "reminders" ("org_id", "is_active")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_client_reminder_assignment_active" ON "client_reminder_assignments" ("patient_id", "reminder_id") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_client_reminder_assignments_patient" ON "client_reminder_assignments" ("patient_id") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_reminder_ack_occurrence" ON "reminder_acknowledgements" ("dsp_id", "visit_id", "assignment_id", "occurrence_key")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_reminder_ack_visit_dsp" ON "reminder_acknowledgements" ("visit_id", "dsp_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_reminder_ack_visit_dsp"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_reminder_ack_occurrence"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_reminder_assignments_patient"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_client_reminder_assignment_active"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_reminders_org_active"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "reminder_acknowledgements"`);
    await queryRunner.query(
      `DROP TABLE IF EXISTS "client_reminder_assignments"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "reminders"`);
  }
}
