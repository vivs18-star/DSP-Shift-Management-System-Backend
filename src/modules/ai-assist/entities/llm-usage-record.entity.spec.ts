import { getMetadataArgsStorage } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  LlmUsageRecord,
  LlmUsageRequestStatus,
} from './llm-usage-record.entity';

describe('LlmUsageRecord entity', () => {
  it('registers table llm_usage_records with expected columns', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (col) => col.target === LlmUsageRecord,
    );
    const names = columns.map((col) => col.options.name ?? col.propertyName);
    expect(names).toEqual(
      expect.arrayContaining([
        'id',
        'org_id',
        'help_chat_session_id',
        'visit_id',
        'caller_user_id',
        'provider',
        'model_id',
        'feature',
        'input_tokens',
        'output_tokens',
        'total_tokens',
        'cache_read_input_tokens',
        'cache_write_input_tokens',
        'request_status',
        'duration_ms',
        'requested_at',
        'correlation_id',
        'estimated_input_cost',
        'estimated_output_cost',
        'estimated_total_cost',
        'currency',
        'pricing_version',
        'error_category',
        'created_at',
        'updated_at',
      ]),
    );
  });

  it('allows nullable token counts on the entity', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (col) => col.target === LlmUsageRecord,
    );
    const inputTokens = columns.find(
      (col) => col.propertyName === 'inputTokens',
    );
    const outputTokens = columns.find(
      (col) => col.propertyName === 'outputTokens',
    );
    expect(inputTokens?.options.nullable).toBe(true);
    expect(outputTokens?.options.nullable).toBe(true);
  });

  it('defines nullable attribution columns with SET NULL relations', () => {
    const storage = getMetadataArgsStorage();
    const columns = storage.columns.filter(
      (col) => col.target === LlmUsageRecord,
    );
    for (const name of ['help_chat_session_id', 'visit_id', 'caller_user_id']) {
      const column = columns.find((col) => col.options.name === name);
      expect(column?.options.nullable).toBe(true);
      expect(column?.options.type).toBe('uuid');
    }
    const relations = storage.relations.filter(
      (rel) => rel.target === LlmUsageRecord,
    );
    for (const property of ['helpChatSession', 'visit', 'callerUser']) {
      const relation = relations.find((rel) => rel.propertyName === property);
      expect(relation?.relationType).toBe('many-to-one');
      expect(relation?.options.onDelete).toBe('SET NULL');
    }
  });

  it('defines request status enum values aligned with migration check', () => {
    expect(Object.values(LlmUsageRequestStatus)).toEqual([
      'success',
      'failure',
      'timeout',
    ]);
  });
});

describe('CreateLlmUsageRecords1791400000000 migration', () => {
  const migrationPath = join(
    __dirname,
    '../../../database/migrations/1791400000000-create-llm-usage-records.ts',
  );

  it('creates llm_usage_records with attribution, indexes, and constraints', () => {
    const sql = readFileSync(migrationPath, 'utf8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS llm_usage_records');
    expect(sql).toContain('REFERENCES organizations(id)');
    expect(sql).toContain(
      'REFERENCES help_chat_sessions(id) ON DELETE SET NULL',
    );
    expect(sql).toContain('REFERENCES visits(id) ON DELETE SET NULL');
    expect(sql).toContain('REFERENCES users(id) ON DELETE SET NULL');
    expect(sql).not.toMatch(/help_chat_session_id UUID\s+NOT NULL/);
    expect(sql).toContain('chk_llm_usage_request_status');
    expect(sql).toContain('IDX_llm_usage_records_org_requested_at');
    expect(sql).toContain('IDX_llm_usage_records_feature_requested_at');
    expect(sql).toContain('IDX_llm_usage_records_provider_model_requested_at');
    expect(sql).toContain('IDX_llm_usage_records_correlation_id');
    expect(sql).toContain('IDX_llm_usage_records_help_chat_session');
    expect(sql).toContain('IDX_llm_usage_records_visit');
    expect(sql).toContain('IDX_llm_usage_records_caller_user_requested_at');
    expect(sql).toContain('DROP TABLE IF EXISTS llm_usage_records');
  });
});
