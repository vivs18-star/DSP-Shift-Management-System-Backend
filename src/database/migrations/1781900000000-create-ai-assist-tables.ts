import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAiAssistTables1781900000000 implements MigrationInterface {
  name = 'CreateAiAssistTables1781900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_suggestions (
        id                      UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id                  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        visit_id                UUID         NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        shift_care_plan_item_id UUID         REFERENCES shift_care_plan_items(id) ON DELETE SET NULL,
        suggestion_type         VARCHAR(32)  NOT NULL,
        status                  VARCHAR(32)  NOT NULL DEFAULT 'AWAITING_REVIEW',
        confidence              VARCHAR(16),
        item_type_label         VARCHAR(255),
        suggestion_text         TEXT         NOT NULL,
        edited_text             TEXT,
        fastapi_response        JSONB,
        fields                  JSONB,
        usage                   JSONB,
        care_plan_coverage      JSONB,
        assigned_to_user_id     UUID         REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by_user_id     UUID         REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at             TIMESTAMP,
        reject_reason           TEXT,
        escalated_at            TIMESTAMP,
        external_request_id     VARCHAR(128),
        created_at              TIMESTAMP    NOT NULL DEFAULT NOW(),
        updated_at              TIMESTAMP    NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_ai_suggestion_visit_item_type UNIQUE (org_id, visit_id, shift_care_plan_item_id, suggestion_type)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_suggestions_org_status
        ON ai_suggestions (org_id, status)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_suggestions_org_created
        ON ai_suggestions (org_id, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_suggestion_events (
        id              UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id          UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        suggestion_id   UUID         NOT NULL REFERENCES ai_suggestions(id) ON DELETE CASCADE,
        visit_id        UUID         NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        event_type      VARCHAR(32)  NOT NULL,
        actor_user_id   UUID         REFERENCES users(id) ON DELETE SET NULL,
        message         TEXT         NOT NULL,
        metadata        JSONB,
        created_at      TIMESTAMP    NOT NULL DEFAULT NOW()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_suggestion_events_org_created
        ON ai_suggestion_events (org_id, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_suggestion_events_suggestion
        ON ai_suggestion_events (suggestion_id)
    `);

    console.log('✅ Created ai_suggestions and ai_suggestion_events tables');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS ai_suggestion_events`);
    await queryRunner.query(`DROP TABLE IF EXISTS ai_suggestions`);
    console.log('✅ Dropped ai assist tables');
  }
}
