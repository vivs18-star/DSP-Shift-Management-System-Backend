import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCareSessionStaffingTables1786300000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "care_sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "client_id" uuid NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'OPEN',
        "started_at" TIMESTAMP NOT NULL,
        "ended_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_care_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_care_sessions_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_care_sessions_client" FOREIGN KEY ("client_id")
          REFERENCES "patients"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_care_sessions_org_client" ON "care_sessions" ("org_id", "client_id")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_care_sessions_open" ON "care_sessions" ("org_id", "client_id")
        WHERE "status" = 'OPEN'
    `);

    await queryRunner.query(`
      CREATE TABLE "care_staffing_intervals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "care_session_id" uuid NOT NULL,
        "ratio" varchar(20) NOT NULL,
        "started_at" TIMESTAMP NOT NULL,
        "ended_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_care_staffing_intervals" PRIMARY KEY ("id"),
        CONSTRAINT "FK_care_staffing_intervals_session" FOREIGN KEY ("care_session_id")
          REFERENCES "care_sessions"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_care_staffing_intervals_session"
        ON "care_staffing_intervals" ("care_session_id")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_care_staffing_intervals_one_open"
        ON "care_staffing_intervals" ("care_session_id")
        WHERE "ended_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "two_to_one_confirmations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "care_session_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "role" varchar(20) NOT NULL,
        "response" varchar(20) NOT NULL DEFAULT 'PENDING',
        "deadline_at" TIMESTAMP NOT NULL,
        "responded_at" TIMESTAMP,
        "escalated_to_admin" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_two_to_one_confirmations" PRIMARY KEY ("id"),
        CONSTRAINT "FK_two_to_one_confirmations_session" FOREIGN KEY ("care_session_id")
          REFERENCES "care_sessions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_two_to_one_confirmations_visit" FOREIGN KEY ("visit_id")
          REFERENCES "visits"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_two_to_one_confirmations_dsp" FOREIGN KEY ("dsp_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_two_to_one_confirmations_session"
        ON "two_to_one_confirmations" ("care_session_id")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_two_to_one_confirmations_pending"
        ON "two_to_one_confirmations" ("deadline_at")
        WHERE "response" = 'PENDING'
    `);

    await queryRunner.query(`
      ALTER TABLE "visits" ADD "care_session_id" uuid
    `);
    await queryRunner.query(`
      ALTER TABLE "visits" ADD CONSTRAINT "FK_visits_care_session"
        FOREIGN KEY ("care_session_id") REFERENCES "care_sessions"("id")
        ON DELETE SET NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_visits_care_session" ON "visits" ("care_session_id")
        WHERE "care_session_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_visits_care_session"`);
    await queryRunner.query(
      `ALTER TABLE "visits" DROP CONSTRAINT IF EXISTS "FK_visits_care_session"`,
    );
    await queryRunner.query(
      `ALTER TABLE "visits" DROP COLUMN IF EXISTS "care_session_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "two_to_one_confirmations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "care_staffing_intervals"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "care_sessions"`);
  }
}
