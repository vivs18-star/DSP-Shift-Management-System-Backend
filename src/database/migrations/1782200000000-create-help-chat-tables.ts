import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateHelpChatTables1782200000000 implements MigrationInterface {
  name = 'CreateHelpChatTables1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE help_chat_session_status_enum AS ENUM ('ACTIVE', 'ENDED');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE help_chat_message_role_enum AS ENUM ('USER', 'ASSISTANT', 'SYSTEM');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS help_chat_sessions (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        org_id uuid NOT NULL,
        user_id uuid NOT NULL,
        status help_chat_session_status_enum NOT NULL DEFAULT 'ACTIVE',
        login_key text NOT NULL,
        started_at timestamptz NOT NULL DEFAULT now(),
        ended_at timestamptz,
        last_message_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        CONSTRAINT pk_help_chat_sessions PRIMARY KEY (id),
        CONSTRAINT fk_help_chat_sessions_org FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
        CONSTRAINT fk_help_chat_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_sessions_user_login_status
        ON help_chat_sessions (user_id, login_key, status)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_help_chat_sessions_active_login
        ON help_chat_sessions (user_id, login_key)
        WHERE status = 'ACTIVE' AND deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS help_chat_messages (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        session_id uuid NOT NULL,
        role help_chat_message_role_enum NOT NULL,
        content text NOT NULL,
        grounded boolean NOT NULL DEFAULT true,
        confidence_score numeric,
        fallback_reason text,
        provider_request_id text,
        agent_name text,
        requires_confirmation boolean,
        tools_used jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_help_chat_messages PRIMARY KEY (id),
        CONSTRAINT fk_help_chat_messages_session FOREIGN KEY (session_id) REFERENCES help_chat_sessions(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_help_chat_messages_session_created
        ON help_chat_messages (session_id, created_at)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS help_chat_messages`);
    await queryRunner.query(`DROP TABLE IF EXISTS help_chat_sessions`);
    await queryRunner.query(`DROP TYPE IF EXISTS help_chat_message_role_enum`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS help_chat_session_status_enum`,
    );
  }
}
