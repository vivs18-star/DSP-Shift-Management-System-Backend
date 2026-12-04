import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chat: org-scoped threads, participants (composite PK), and messages.
 */
export class CreateChatTables1780000000007 implements MigrationInterface {
  name = 'CreateChatTables1780000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE thread_type_enum AS ENUM ('Direct', 'Room');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    const threadsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_threads'`,
    );
    if (threadsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "chat_threads" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "org_id" uuid NOT NULL,
          "thread_type" thread_type_enum NOT NULL,
          "title" character varying(255),
          "last_message_at" TIMESTAMP WITH TIME ZONE,
          "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_chat_threads" PRIMARY KEY ("id"),
          CONSTRAINT "FK_chat_threads_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_threads_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_threads_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_threads_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_threads_org_id" ON "chat_threads" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_threads_deleted_at" ON "chat_threads" ("deleted_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_threads_org_last_message" ON "chat_threads" ("org_id", "last_message_at" DESC) WHERE "deleted_at" IS NULL`,
      );
    }

    const participantsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_thread_participants'`,
    );
    if (participantsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "chat_thread_participants" (
          "thread_id" uuid NOT NULL,
          "user_id" uuid NOT NULL,
          "joined_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "last_read_at" TIMESTAMP WITH TIME ZONE,
          "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_chat_thread_participants" PRIMARY KEY ("thread_id", "user_id"),
          CONSTRAINT "FK_chat_thread_participants_thread" FOREIGN KEY ("thread_id") REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_thread_participants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_thread_participants_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_thread_participants_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_thread_participants_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_thread_participants_user_id" ON "chat_thread_participants" ("user_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_thread_participants_thread_id" ON "chat_thread_participants" ("thread_id") WHERE "deleted_at" IS NULL`,
      );
    }

    const messagesExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_messages'`,
    );
    if (messagesExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "chat_messages" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "thread_id" uuid NOT NULL,
          "sender_id" uuid NOT NULL,
          "body" text NOT NULL,
          "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_chat_messages" PRIMARY KEY ("id"),
          CONSTRAINT "FK_chat_messages_thread" FOREIGN KEY ("thread_id") REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_messages_sender" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_messages_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_messages_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_chat_messages_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_messages_thread_id_created" ON "chat_messages" ("thread_id", "created_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_chat_messages_deleted_at" ON "chat_messages" ("deleted_at")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const messagesExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_messages'`,
    );
    if (messagesExists.length > 0) {
      await queryRunner.query(`DROP TABLE "chat_messages"`);
    }

    const participantsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_thread_participants'`,
    );
    if (participantsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "chat_thread_participants"`);
    }

    const threadsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chat_threads'`,
    );
    if (threadsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "chat_threads"`);
    }

    await queryRunner.query(`DROP TYPE IF EXISTS thread_type_enum`);
  }
}
