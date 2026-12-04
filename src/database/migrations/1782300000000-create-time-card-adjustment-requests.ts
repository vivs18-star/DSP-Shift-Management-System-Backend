import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTimeCardAdjustmentRequests1782300000000 implements MigrationInterface {
  name = 'CreateTimeCardAdjustmentRequests1782300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "time_card_adjustment_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "requested_by_user_id" uuid NOT NULL,
        "field_to_change" character varying(32) NOT NULL,
        "requested_value" jsonb NOT NULL,
        "explanation" text,
        "time_change_reason" text,
        "status" character varying(16) NOT NULL DEFAULT 'PENDING',
        "denial_reason" text,
        "resolved_by_user_id" uuid,
        "resolved_at" TIMESTAMP,
        "resolve_token" character varying(64) NOT NULL,
        "token_expires_at" TIMESTAMP NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_time_card_adjustment_requests" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_time_card_adjustment_requests_resolve_token" UNIQUE ("resolve_token"),
        CONSTRAINT "FK_time_card_adjustment_requests_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_time_card_adjustment_requests_visit" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_time_card_adjustment_requests_requested_by" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id"),
        CONSTRAINT "FK_time_card_adjustment_requests_resolved_by" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id")
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_time_card_adjustment_pending_visit"
      ON "time_card_adjustment_requests" ("visit_id")
      WHERE "status" = 'PENDING'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_time_card_adjustment_pending_visit"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "time_card_adjustment_requests"`,
    );
  }
}
