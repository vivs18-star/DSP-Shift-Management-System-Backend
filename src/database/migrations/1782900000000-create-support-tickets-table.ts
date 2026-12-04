import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportTickets1782900000000 implements MigrationInterface {
  name = 'CreateSupportTickets1782900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_tickets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "freshdesk_ticket_id" bigint NOT NULL,
        "ticket_url" text,
        "status" text NOT NULL DEFAULT 'open',
        "session_id" text,
        "org_id" text,
        "caller_user_id" text,
        "user_name" text,
        "user_email" text,
        "subject" text NOT NULL,
        "description" text,
        "issue_category" text,
        "priority" integer NOT NULL DEFAULT 2,
        "escalation_reason" text,
        "metadata" jsonb DEFAULT '{}',
        "created_at" timestamptz DEFAULT now(),
        "updated_at" timestamptz DEFAULT now(),
        CONSTRAINT "PK_support_tickets" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "support_tickets_session_id_idx"
        ON "support_tickets" ("session_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "support_tickets_freshdesk_ticket_id_idx"
        ON "support_tickets" ("freshdesk_ticket_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "support_tickets_org_id_idx"
        ON "support_tickets" ("org_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "support_tickets_org_id_idx"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "support_tickets_freshdesk_ticket_id_idx"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "support_tickets_session_id_idx"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "support_tickets"`);
  }
}
