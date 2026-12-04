import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOfflineClockEvents1792600000000
  implements MigrationInterface
{
  name = 'CreateOfflineClockEvents1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "offline_clock_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_id" uuid NOT NULL,
        "client_id" uuid NOT NULL,
        "visit_id" uuid,
        "client_event_id" uuid NOT NULL,
        "action" character varying(20) NOT NULL,
        "device_captured_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "device_timezone" character varying(64),
        "location_available" boolean NOT NULL DEFAULT false,
        "latitude" numeric(10,8),
        "longitude" numeric(11,8),
        "location_accuracy_meters" numeric,
        "location_captured_at" TIMESTAMP WITH TIME ZONE,
        "location_source" character varying(20),
        "location_unavailable_reason" character varying(100),
        "status" character varying(30) NOT NULL DEFAULT 'OFFLINE_PENDING_REVIEW',
        "is_official" boolean NOT NULL DEFAULT false,
        "review_flags" jsonb NOT NULL DEFAULT '[]',
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "review_note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_offline_clock_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_offline_clock_events_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_offline_clock_events_dsp"
          FOREIGN KEY ("dsp_id") REFERENCES "users"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_offline_clock_events_client"
          FOREIGN KEY ("client_id") REFERENCES "patients"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_offline_clock_events_visit"
          FOREIGN KEY ("visit_id") REFERENCES "visits"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_offline_clock_events_dsp_client_event"
       ON "offline_clock_events" ("dsp_id", "client_event_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_clock_events_org_status_created"
       ON "offline_clock_events" ("org_id", "status", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_clock_events_visit"
       ON "offline_clock_events" ("visit_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_clock_events_visit"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_clock_events_org_status_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_offline_clock_events_dsp_client_event"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "offline_clock_events"`);
  }
}
