import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportTicketLinkToHelpChatMessages1785400000000 implements MigrationInterface {
  name = 'AddSupportTicketLinkToHelpChatMessages1785400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        ADD COLUMN IF NOT EXISTS escalated boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS support_ticket_id uuid,
        ADD COLUMN IF NOT EXISTS support_ticket_number varchar
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE help_chat_messages
          ADD CONSTRAINT fk_help_chat_messages_support_ticket
          FOREIGN KEY (support_ticket_id)
          REFERENCES support_tickets(id)
          ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_messages_support_ticket
        ON help_chat_messages (support_ticket_id)
        WHERE support_ticket_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_help_chat_messages_support_ticket
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        DROP CONSTRAINT IF EXISTS fk_help_chat_messages_support_ticket
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        DROP COLUMN IF EXISTS support_ticket_number,
        DROP COLUMN IF EXISTS support_ticket_id,
        DROP COLUMN IF EXISTS escalated
    `);
  }
}
