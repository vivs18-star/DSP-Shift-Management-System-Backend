import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateChatThreadTags1787700000000 implements MigrationInterface {
  name = 'CreateChatThreadTags1787700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE chat_thread_tag_kind_enum AS ENUM ('User', 'Dsp', 'Client', 'County')
    `);

    await queryRunner.query(`
      CREATE TABLE "chat_thread_tags" (
        "thread_id" uuid NOT NULL,
        "tag_kind" chat_thread_tag_kind_enum NOT NULL,
        "reference_id" varchar(255) NOT NULL,
        "org_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_chat_thread_tags" PRIMARY KEY ("thread_id", "tag_kind", "reference_id"),
        CONSTRAINT "FK_chat_thread_tags_thread" FOREIGN KEY ("thread_id")
          REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_chat_thread_tags_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_chat_thread_tags_thread_id"
        ON "chat_thread_tags" ("thread_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_chat_thread_tags_thread_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "chat_thread_tags"`);
    await queryRunner.query(`DROP TYPE IF EXISTS chat_thread_tag_kind_enum`);
  }
}
