import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAiAnalyticsSessions1787300000001
  implements MigrationInterface
{
  name = 'CreateAiAnalyticsSessions1787300000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_analytics_sessions (
        id               UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id           UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id          UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        conversation_id  VARCHAR(128) NOT NULL DEFAULT 'default',
        messages         JSONB        NOT NULL DEFAULT '[]',
        page_context     JSONB        NOT NULL DEFAULT '[]',
        expires_at       TIMESTAMP    NOT NULL,
        created_at       TIMESTAMP    NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMP    NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_ai_analytics_session UNIQUE (org_id, user_id, conversation_id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_analytics_sessions_expires
        ON ai_analytics_sessions (expires_at)
    `);

    console.log('✅ Created ai_analytics_sessions table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS ai_analytics_sessions`);
    console.log('✅ Dropped ai_analytics_sessions table');
  }
}
