import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixHelpChatToolsUsedColumnType1782700000000 implements MigrationInterface {
  name = 'FixHelpChatToolsUsedColumnType1782700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        column_udt_name text;
      BEGIN
        SELECT udt_name
        INTO column_udt_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'help_chat_messages'
          AND column_name = 'tools_used';

        IF column_udt_name IS NULL THEN
          ALTER TABLE help_chat_messages
            ADD COLUMN tools_used jsonb;
        ELSIF column_udt_name = '_text' THEN
          ALTER TABLE help_chat_messages
            ALTER COLUMN tools_used TYPE jsonb
            USING to_jsonb(tools_used);
        ELSIF column_udt_name <> 'jsonb' THEN
          ALTER TABLE help_chat_messages
            ALTER COLUMN tools_used TYPE jsonb
            USING tools_used::text::jsonb;
        END IF;
      END $$;
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No-op: keep jsonb column on revert.
  }
}
