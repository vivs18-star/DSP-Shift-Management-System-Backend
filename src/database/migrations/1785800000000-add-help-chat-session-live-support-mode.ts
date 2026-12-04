import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Help Chat live-support handoff:
 * - sessions: link to support ticket + human_handoff_active flag
 * - messages: STAFF role + optional author_user_id for mirrored staff replies
 */
export class AddHelpChatSessionLiveSupportMode1785800000000 implements MigrationInterface {
  name = 'AddHelpChatSessionLiveSupportMode1785800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE help_chat_sessions
        ADD COLUMN IF NOT EXISTS support_ticket_id uuid,
        ADD COLUMN IF NOT EXISTS human_handoff_active boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE help_chat_sessions
          ADD CONSTRAINT fk_help_chat_sessions_support_ticket
          FOREIGN KEY (support_ticket_id)
          REFERENCES support_tickets(id)
          ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_sessions_support_ticket
        ON help_chat_sessions (support_ticket_id)
        WHERE support_ticket_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_sessions_human_handoff
        ON help_chat_sessions (human_handoff_active)
        WHERE human_handoff_active = true
    `);

    // Extend message role enum for staff replies mirrored from support tickets.
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TYPE help_chat_message_role_enum ADD VALUE IF NOT EXISTS 'STAFF';
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        ADD COLUMN IF NOT EXISTS author_user_id uuid
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE help_chat_messages
          ADD CONSTRAINT fk_help_chat_messages_author_user
          FOREIGN KEY (author_user_id)
          REFERENCES users(id)
          ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_messages_author_user
        ON help_chat_messages (author_user_id)
        WHERE author_user_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_help_chat_messages_author_user
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        DROP CONSTRAINT IF EXISTS fk_help_chat_messages_author_user
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
        DROP COLUMN IF EXISTS author_user_id
    `);
    // Postgres cannot easily remove an enum value; leave STAFF in place on down.

    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_help_chat_sessions_human_handoff
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_help_chat_sessions_support_ticket
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_sessions
        DROP CONSTRAINT IF EXISTS fk_help_chat_sessions_support_ticket
    `);
    await queryRunner.query(`
      ALTER TABLE help_chat_sessions
        DROP COLUMN IF EXISTS human_handoff_active,
        DROP COLUMN IF EXISTS support_ticket_id
    `);
  }
}
