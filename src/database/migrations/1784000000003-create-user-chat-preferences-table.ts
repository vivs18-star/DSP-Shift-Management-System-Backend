import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserChatPreferences1784000000003 implements MigrationInterface {
  name = 'CreateUserChatPreferences1784000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_chat_preferences" (
        "user_id" uuid NOT NULL,
        "org_id" text,
        "language" text,
        "reading_level" text,
        "response_length" text,
        "output_format" text,
        "tone" text,
        "units" text,
        "time_format" text,
        "accessibility" jsonb,
        "show_examples" text,
        "show_warnings" boolean,
        "preferred_terminology" text,
        "workflow_preference" boolean,
        "markdown_preference" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_chat_preferences" PRIMARY KEY ("user_id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "user_chat_preferences_org_id_idx"
        ON "user_chat_preferences" ("org_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "user_chat_preferences_org_id_idx"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "user_chat_preferences"`);
  }
}
