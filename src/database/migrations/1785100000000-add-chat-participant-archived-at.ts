import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddChatParticipantArchivedAt1785100000000 implements MigrationInterface {
  name = 'AddChatParticipantArchivedAt1785100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chat_thread_participants"
      ADD COLUMN IF NOT EXISTS "archived_at" timestamptz,
      ADD COLUMN IF NOT EXISTS "archived_by" uuid
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_chat_thread_participants_archived_at"
        ON "chat_thread_participants" ("archived_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_chat_thread_participants_archived_at"
    `);

    await queryRunner.query(` 
      ALTER TABLE "chat_thread_participants"
      DROP COLUMN IF EXISTS "archived_by",
      DROP COLUMN IF EXISTS "archived_at"
    `);
  }
}
