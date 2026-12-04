import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpandSupportTicketingSchema1785300000000 implements MigrationInterface {
  name = 'ExpandSupportTicketingSchema1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_number_counters (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        org_id uuid NOT NULL,
        last_number integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_support_ticket_number_counters PRIMARY KEY (id),
        CONSTRAINT uq_support_ticket_number_counters_org UNIQUE (org_id),
        CONSTRAINT fk_support_ticket_number_counters_org
          FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ADD COLUMN IF NOT EXISTS ticket_number varchar(32),
        ADD COLUMN IF NOT EXISTS source varchar(32) DEFAULT 'MANUAL',
        ADD COLUMN IF NOT EXISTS routed_team varchar(32),
        ADD COLUMN IF NOT EXISTS requester_user_id uuid,
        ADD COLUMN IF NOT EXISTS created_by_user_id uuid,
        ADD COLUMN IF NOT EXISTS assigned_to_user_id uuid,
        ADD COLUMN IF NOT EXISTS dsp_user_id uuid,
        ADD COLUMN IF NOT EXISTS patient_id uuid,
        ADD COLUMN IF NOT EXISTS visit_id uuid,
        ADD COLUMN IF NOT EXISTS help_chat_session_id uuid,
        ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
        ADD COLUMN IF NOT EXISTS closed_at timestamptz,
        ADD COLUMN IF NOT EXISTS reopened_at timestamptz,
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
        ADD COLUMN IF NOT EXISTS created_by uuid,
        ADD COLUMN IF NOT EXISTS updated_by uuid,
        ADD COLUMN IF NOT EXISTS priority_level varchar(16)
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET priority_level = CASE priority
        WHEN 1 THEN 'LOW'
        WHEN 2 THEN 'MEDIUM'
        WHEN 3 THEN 'HIGH'
        WHEN 4 THEN 'CRITICAL'
        ELSE 'MEDIUM'
      END
      WHERE priority_level IS NULL
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET status = UPPER(status)
      WHERE status IS NOT NULL
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET status = 'OPEN'
      WHERE status IS NULL OR status NOT IN (
        'OPEN', 'IN_PROGRESS', 'WAITING_ON_USER', 'RESOLVED', 'CLOSED', 'REOPENED'
      )
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET requester_user_id = caller_user_id::uuid
      WHERE requester_user_id IS NULL
        AND caller_user_id IS NOT NULL
        AND caller_user_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET help_chat_session_id = session_id::uuid
      WHERE help_chat_session_id IS NULL
        AND session_id IS NOT NULL
        AND session_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET source = 'HELP_CHAT_ESCALATION'
      WHERE source IS NULL
        AND (help_chat_session_id IS NOT NULL OR session_id IS NOT NULL)
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET source = 'MANUAL'
      WHERE source IS NULL
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET issue_category = UPPER(REPLACE(issue_category, ' ', '_'))
      WHERE issue_category IS NOT NULL
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET routed_team = CASE issue_category
        WHEN 'TECHNICAL' THEN 'TECHNICAL'
        WHEN 'BILLING' THEN 'BILLING'
        WHEN 'IT_INFRASTRUCTURE' THEN 'IT'
        WHEN 'IT' THEN 'IT'
        WHEN 'GENERAL_SUPPORT' THEN 'SUPPORT'
        WHEN 'GENERAL' THEN 'SUPPORT'
        ELSE NULL
      END
      WHERE routed_team IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN freshdesk_ticket_id DROP NOT NULL,
        ALTER COLUMN freshdesk_ticket_id SET DEFAULT 0
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN org_id TYPE uuid
        USING (
          CASE
            WHEN org_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN org_id::uuid
            ELSE NULL
          END
        )
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        DROP COLUMN IF EXISTS priority
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        RENAME COLUMN priority_level TO priority
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN priority SET DEFAULT 'MEDIUM'
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN status SET DEFAULT 'OPEN'
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN source SET NOT NULL,
        ALTER COLUMN source SET DEFAULT 'MANUAL'
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_org
          FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_requester_user
          FOREIGN KEY (requester_user_id) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_created_by_user
          FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_assigned_to_user
          FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_dsp_user
          FOREIGN KEY (dsp_user_id) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_patient
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_visit
          FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_help_chat_session
          FOREIGN KEY (help_chat_session_id) REFERENCES help_chat_sessions(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE support_tickets
          ADD CONSTRAINT fk_support_tickets_updated_by
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_org_ticket_number
        ON support_tickets (org_id, ticket_number)
        WHERE ticket_number IS NOT NULL AND deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_org_status
        ON support_tickets (org_id, status)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_org_category
        ON support_tickets (org_id, issue_category)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_org_assigned_to
        ON support_tickets (org_id, assigned_to_user_id)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_org_created_at
        ON support_tickets (org_id, created_at DESC)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_help_chat_session
        ON support_tickets (help_chat_session_id)
        WHERE help_chat_session_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        ticket_id uuid NOT NULL,
        author_user_id uuid NOT NULL,
        body text NOT NULL,
        is_internal boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        created_by uuid,
        updated_by uuid,
        CONSTRAINT pk_support_ticket_messages PRIMARY KEY (id),
        CONSTRAINT fk_support_ticket_messages_ticket
          FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_messages_author
          FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_support_ticket_messages_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_support_ticket_messages_updated_by
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket_created
        ON support_ticket_messages (ticket_id, created_at)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_internal_notes (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        ticket_id uuid NOT NULL,
        author_user_id uuid NOT NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        created_by uuid,
        updated_by uuid,
        CONSTRAINT pk_support_ticket_internal_notes PRIMARY KEY (id),
        CONSTRAINT fk_support_ticket_internal_notes_ticket
          FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_internal_notes_author
          FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT fk_support_ticket_internal_notes_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_support_ticket_internal_notes_updated_by
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_ticket_internal_notes_ticket_created
        ON support_ticket_internal_notes (ticket_id, created_at)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_attachments (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        ticket_id uuid NOT NULL,
        message_id uuid,
        internal_note_id uuid,
        file_id uuid NOT NULL,
        uploaded_by_user_id uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        CONSTRAINT pk_support_ticket_attachments PRIMARY KEY (id),
        CONSTRAINT fk_support_ticket_attachments_ticket
          FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_attachments_message
          FOREIGN KEY (message_id) REFERENCES support_ticket_messages(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_attachments_internal_note
          FOREIGN KEY (internal_note_id) REFERENCES support_ticket_internal_notes(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_attachments_file
          FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE RESTRICT,
        CONSTRAINT fk_support_ticket_attachments_uploaded_by
          FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_ticket
        ON support_ticket_attachments (ticket_id)
        WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_events (
        id uuid NOT NULL DEFAULT uuid_generate_v4(),
        org_id uuid NOT NULL,
        ticket_id uuid NOT NULL,
        event_type varchar(32) NOT NULL,
        actor_user_id uuid,
        message text NOT NULL,
        metadata jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_support_ticket_events PRIMARY KEY (id),
        CONSTRAINT fk_support_ticket_events_org
          FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_events_ticket
          FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT fk_support_ticket_events_actor
          FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket_created
        ON support_ticket_events (ticket_id, created_at)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS support_ticket_events`);
    await queryRunner.query(`DROP TABLE IF EXISTS support_ticket_attachments`);
    await queryRunner.query(
      `DROP TABLE IF EXISTS support_ticket_internal_notes`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS support_ticket_messages`);
    await queryRunner.query(
      `DROP TABLE IF EXISTS support_ticket_number_counters`,
    );

    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_support_tickets_help_chat_session`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_support_tickets_org_created_at`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_support_tickets_org_assigned_to`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_support_tickets_org_category`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_support_tickets_org_status`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS uq_support_tickets_org_ticket_number`,
    );

    await queryRunner.query(`
      ALTER TABLE support_tickets
        DROP CONSTRAINT IF EXISTS fk_support_tickets_updated_by,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_created_by,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_help_chat_session,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_visit,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_patient,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_dsp_user,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_assigned_to_user,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_created_by_user,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_requester_user,
        DROP CONSTRAINT IF EXISTS fk_support_tickets_org
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ADD COLUMN IF NOT EXISTS priority_int integer NOT NULL DEFAULT 2
    `);

    await queryRunner.query(`
      UPDATE support_tickets
      SET priority_int = CASE priority
        WHEN 'LOW' THEN 1
        WHEN 'MEDIUM' THEN 2
        WHEN 'HIGH' THEN 3
        WHEN 'CRITICAL' THEN 4
        ELSE 2
      END
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        DROP COLUMN IF EXISTS priority
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        RENAME COLUMN priority_int TO priority
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        ALTER COLUMN org_id TYPE text
        USING org_id::text
    `);

    await queryRunner.query(`
      ALTER TABLE support_tickets
        DROP COLUMN IF EXISTS ticket_number,
        DROP COLUMN IF EXISTS source,
        DROP COLUMN IF EXISTS routed_team,
        DROP COLUMN IF EXISTS requester_user_id,
        DROP COLUMN IF EXISTS created_by_user_id,
        DROP COLUMN IF EXISTS assigned_to_user_id,
        DROP COLUMN IF EXISTS dsp_user_id,
        DROP COLUMN IF EXISTS patient_id,
        DROP COLUMN IF EXISTS visit_id,
        DROP COLUMN IF EXISTS help_chat_session_id,
        DROP COLUMN IF EXISTS resolved_at,
        DROP COLUMN IF EXISTS closed_at,
        DROP COLUMN IF EXISTS reopened_at,
        DROP COLUMN IF EXISTS deleted_at,
        DROP COLUMN IF EXISTS created_by,
        DROP COLUMN IF EXISTS updated_by
    `);
  }
}
