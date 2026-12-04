import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddToolsUsedToHelpChatMessages1782600000000 implements MigrationInterface {
  name = 'AddToolsUsedToHelpChatMessages1782600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
      ADD COLUMN IF NOT EXISTS tools_used jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE help_chat_messages
      DROP COLUMN IF EXISTS tools_used
    `);
  }
}
