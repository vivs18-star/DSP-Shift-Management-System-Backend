import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AI ticket classification (BUG | FEATURE | ANSWERABLE) and GitHub issue link
 * for BUG/FEATURE tickets routed to Technical Support.
 */
export class AddSupportTicketClassificationAndGithub1785920000000 implements MigrationInterface {
  name = 'AddSupportTicketClassificationAndGithub1785920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        ADD COLUMN IF NOT EXISTS "classification" varchar(32) NULL,
        ADD COLUMN IF NOT EXISTS "github_issue_number" integer NULL,
        ADD COLUMN IF NOT EXISTS "github_issue_url" text NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        DROP COLUMN IF EXISTS "github_issue_url",
        DROP COLUMN IF EXISTS "github_issue_number",
        DROP COLUMN IF EXISTS "classification"
    `);
  }
}
