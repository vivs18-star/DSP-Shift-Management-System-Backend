import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDspMatchOfferTables1791400000000 implements MigrationInterface {
  name = 'CreateDspMatchOfferTables1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_match_missed_events" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_user_id" uuid NOT NULL,
        "search_key" varchar(64) NOT NULL,
        "occurred_on" date NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_dsp_match_missed_dsp_search_day"
      ON "dsp_match_missed_events" ("dsp_user_id", "search_key", "occurred_on")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_dsp_match_missed_org_day"
      ON "dsp_match_missed_events" ("org_id", "occurred_on")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_match_offer_snoozes" (
        "dsp_user_id" uuid PRIMARY KEY,
        "org_id" uuid NOT NULL,
        "snooze_until" TIMESTAMPTZ NOT NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dsp_match_offer_tokens" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_user_id" uuid NOT NULL,
        "token_hash" varchar(64) NOT NULL,
        "match_count" int NOT NULL,
        "period_on" date NOT NULL,
        "expires_at" TIMESTAMPTZ NOT NULL,
        "used_at" TIMESTAMPTZ NULL,
        "decision" varchar(8) NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_dsp_match_offer_token_hash"
      ON "dsp_match_offer_tokens" ("token_hash")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_dsp_match_offer_dsp_period"
      ON "dsp_match_offer_tokens" ("dsp_user_id", "period_on")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_match_offer_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_match_offer_snoozes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dsp_match_missed_events"`);
  }
}
