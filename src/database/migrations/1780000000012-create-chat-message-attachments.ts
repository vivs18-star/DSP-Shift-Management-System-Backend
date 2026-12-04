import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateChatMessageAttachments1780000000009 implements MigrationInterface {
  name = 'CreateChatMessageAttachments1780000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE attachment_type_enum AS ENUM ('image', 'document');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_message_attachments'`,
    );

    if (tableExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "chat_message_attachments" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "message_id" uuid NOT NULL,
          "file_url" text NOT NULL,
          "file_name" character varying(255) NOT NULL,
          "mime_type" character varying(100) NOT NULL,
          "file_size" bigint NOT NULL,
          "attachment_type" attachment_type_enum NOT NULL,
          "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_chat_message_attachments" PRIMARY KEY ("id"),
          CONSTRAINT "FK_chat_message_attachments_message" FOREIGN KEY ("message_id") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_message_attachments_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_message_attachments_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_message_attachments_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);

      await queryRunner.query(
        `CREATE INDEX "IDX_chat_message_attachments_message_id" ON "chat_message_attachments" ("message_id")`,
      );

      await queryRunner.query(
        `CREATE INDEX "IDX_chat_message_attachments_deleted_at" ON "chat_message_attachments" ("deleted_at")`,
      );

      await queryRunner.query(
        `CREATE INDEX "IDX_chat_message_attachments_type" ON "chat_message_attachments" ("attachment_type") WHERE "deleted_at" IS NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_message_attachments'`,
    );

    if (tableExists.length > 0) {
      await queryRunner.query(`DROP TABLE "chat_message_attachments"`);
    }

    await queryRunner.query(`DROP TYPE IF EXISTS attachment_type_enum`);
  }
}
