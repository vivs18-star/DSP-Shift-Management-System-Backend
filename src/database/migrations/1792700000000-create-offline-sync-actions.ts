import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RG-MOB-11: offline field actions (clock, break, incident) queued on a device
 * and synced later. Payloads are stored AES-256-GCM encrypted; every state
 * change is recorded in an append-only event table. Non-destructive.
 */
export class CreateOfflineSyncActions1792700000000
  implements MigrationInterface
{
  name = 'CreateOfflineSyncActions1792700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "offline_sync_actions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "user_role" character varying(40),
        "action_id" uuid NOT NULL,
        "action_type" character varying(20) NOT NULL,
        "visit_id" uuid,
        "visit_action_id" uuid,
        "status" character varying(20) NOT NULL,
        "key_version" character varying(10) NOT NULL,
        "payload_iv" text NOT NULL,
        "payload_tag" text NOT NULL,
        "payload_ciphertext" text NOT NULL,
        "payload_hash" character varying(64) NOT NULL,
        "client_recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "server_received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "synced_at" TIMESTAMP WITH TIME ZONE,
        "retry_count" integer NOT NULL DEFAULT 0,
        "last_error" text,
        "next_retry_at" TIMESTAMP WITH TIME ZONE,
        "conflict_reason" text,
        "conflict_details" jsonb,
        "result_entity_id" uuid,
        "source" character varying(20) NOT NULL DEFAULT 'OFFLINE',
        "official" boolean NOT NULL DEFAULT false,
        "compliance_status" character varying(20) NOT NULL,
        "compliance_reviewed_by" uuid,
        "compliance_reviewed_at" TIMESTAMP WITH TIME ZONE,
        "compliance_note" text,
        "resolution" character varying(20),
        "resolved_by" uuid,
        "resolved_at" TIMESTAMP WITH TIME ZONE,
        "resolution_note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_offline_sync_actions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_offline_sync_actions_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_offline_sync_actions_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_offline_sync_actions_org_action_id"
       ON "offline_sync_actions" ("org_id", "action_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_sync_actions_org_status"
       ON "offline_sync_actions" ("org_id", "status", "server_received_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_sync_actions_user_status"
       ON "offline_sync_actions" ("user_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_sync_actions_visit"
       ON "offline_sync_actions" ("visit_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "offline_sync_action_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "sync_action_id" uuid NOT NULL,
        "action_id" uuid NOT NULL,
        "event" character varying(40) NOT NULL,
        "status_after" character varying(20),
        "actor_user_id" uuid,
        "payload_hash" character varying(64),
        "detail" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_offline_sync_action_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_offline_sync_action_events_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_offline_sync_action_events_action"
          FOREIGN KEY ("sync_action_id") REFERENCES "offline_sync_actions"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_sync_action_events_action"
       ON "offline_sync_action_events" ("sync_action_id", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_sync_action_events_action"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "offline_sync_action_events"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_sync_actions_visit"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_sync_actions_user_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_offline_sync_actions_org_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_offline_sync_actions_org_action_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "offline_sync_actions"`);
  }
}
