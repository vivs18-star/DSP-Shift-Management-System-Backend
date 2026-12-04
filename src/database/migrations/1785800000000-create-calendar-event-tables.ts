import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCalendarEventTables1785800000000 implements MigrationInterface {
  name = 'CreateCalendarEventTables1785800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "title" varchar(200) NOT NULL,
        "description" text,
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "is_all_day" boolean NOT NULL DEFAULT false,
        "location" varchar(500),
        "reminder1_minutes" int,
        "reminder2_minutes" int,
        "target_all_users" boolean NOT NULL DEFAULT false,
        "announcement_id" uuid,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_calendar_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_calendar_events_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_calendar_events_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_calendar_events_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcements"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_events_org_starts_at"
      ON "calendar_events" ("org_id", "starts_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_events_org_deleted_at"
      ON "calendar_events" ("org_id", "deleted_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_events_announcement"
      ON "calendar_events" ("announcement_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_event_targets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "event_id" uuid NOT NULL,
        "target_type" varchar(10) NOT NULL,
        "target_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_calendar_event_targets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_calendar_event_targets_event" FOREIGN KEY ("event_id")
          REFERENCES "calendar_events"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_calendar_event_targets_type" CHECK ("target_type" IN ('USER', 'ROLE', 'GROUP')),
        CONSTRAINT "UQ_calendar_event_targets" UNIQUE ("event_id", "target_type", "target_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_event_targets_event"
      ON "calendar_event_targets" ("event_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_event_targets_type_id"
      ON "calendar_event_targets" ("target_type", "target_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_event_ics_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "org_id" uuid NOT NULL,
        "token" varchar(64) NOT NULL,
        "revoked_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_calendar_event_ics_tokens" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_calendar_event_ics_tokens_token" UNIQUE ("token"),
        CONSTRAINT "FK_calendar_event_ics_tokens_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_calendar_event_ics_tokens_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_calendar_event_ics_tokens_user_org"
      ON "calendar_event_ics_tokens" ("user_id", "org_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_event_ics_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_event_targets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_events"`);
  }
}
