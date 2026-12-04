import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stores the staff conclusion shared with the requester when a ticket is
 * resolved or closed.
 */
export class AddSupportTicketConclusion1785700000000 implements MigrationInterface {
  name = 'AddSupportTicketConclusion1785700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "conclusion" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_tickets" DROP COLUMN IF EXISTS "conclusion"`,
    );
  }
}
