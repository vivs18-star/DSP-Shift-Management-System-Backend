import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLlmUsageRecords1791400000000 implements MigrationInterface {
  name = 'CreateLlmUsageRecords1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS llm_usage_records (
        id                        UUID           PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id                    UUID           REFERENCES organizations(id) ON DELETE SET NULL,
        help_chat_session_id      UUID           REFERENCES help_chat_sessions(id) ON DELETE SET NULL,
        visit_id                  UUID           REFERENCES visits(id) ON DELETE SET NULL,
        caller_user_id            UUID           REFERENCES users(id) ON DELETE SET NULL,
        provider                  VARCHAR(32)    NOT NULL,
        model_id                  VARCHAR(255)   NOT NULL,
        feature                   VARCHAR(64)    NOT NULL,
        input_tokens              INTEGER,
        output_tokens             INTEGER,
        total_tokens              INTEGER,
        cache_read_input_tokens   INTEGER,
        cache_write_input_tokens  INTEGER,
        request_status            VARCHAR(16)    NOT NULL,
        duration_ms               INTEGER,
        requested_at              TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
        correlation_id            VARCHAR(128),
        estimated_input_cost      NUMERIC(14, 8),
        estimated_output_cost     NUMERIC(14, 8),
        estimated_total_cost      NUMERIC(14, 8),
        currency                  VARCHAR(3)     DEFAULT 'USD',
        pricing_version           VARCHAR(64),
        error_category            VARCHAR(64),
        created_at                TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
        updated_at                TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_llm_usage_request_status CHECK (
          request_status IN ('success', 'failure', 'timeout')
        ),
        CONSTRAINT chk_llm_usage_total_tokens_nonneg CHECK (
          total_tokens IS NULL OR total_tokens >= 0
        )
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_org_requested_at"
      ON llm_usage_records (org_id, requested_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_feature_requested_at"
      ON llm_usage_records (feature, requested_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_provider_model_requested_at"
      ON llm_usage_records (provider, model_id, requested_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_correlation_id"
      ON llm_usage_records (correlation_id)
      WHERE correlation_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_help_chat_session"
      ON llm_usage_records (help_chat_session_id, requested_at)
      WHERE help_chat_session_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_visit"
      ON llm_usage_records (visit_id, requested_at)
      WHERE visit_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_llm_usage_records_caller_user_requested_at"
      ON llm_usage_records (caller_user_id, requested_at DESC)
      WHERE caller_user_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS llm_usage_records`);
  }
}
