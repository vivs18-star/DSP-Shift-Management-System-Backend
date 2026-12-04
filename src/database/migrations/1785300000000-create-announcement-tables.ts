import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAnnouncementTables1785300000000 implements MigrationInterface {
  name = 'CreateAnnouncementTables1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "title" varchar(200) NOT NULL,
        "body" text NOT NULL,
        "priority" varchar(20) NOT NULL DEFAULT 'NORMAL',
        "target_all_users" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_announcements" PRIMARY KEY ("id"),
        CONSTRAINT "FK_announcements_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_announcements_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_announcements_priority" CHECK ("priority" IN ('NORMAL', 'MEDIUM', 'IMPORTANT'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcements_org_created_at"
      ON "announcements" ("org_id", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcements_org_deleted_at"
      ON "announcements" ("org_id", "deleted_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcement_targets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "announcement_id" uuid NOT NULL,
        "target_type" varchar(10) NOT NULL,
        "target_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_announcement_targets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_announcement_targets_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcements"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_announcement_targets_type" CHECK ("target_type" IN ('USER', 'ROLE', 'GROUP')),
        CONSTRAINT "UQ_announcement_targets" UNIQUE ("announcement_id", "target_type", "target_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcement_targets_announcement"
      ON "announcement_targets" ("announcement_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcement_targets_type_id"
      ON "announcement_targets" ("target_type", "target_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcement_reactions" (
        "announcement_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "emoji" varchar(20) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_announcement_reactions" PRIMARY KEY ("announcement_id", "user_id"),
        CONSTRAINT "FK_announcement_reactions_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcements"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_announcement_reactions_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_announcement_reactions_emoji" CHECK ("emoji" IN
          ('THUMBS_UP', 'HEART', 'CLAP', 'LAUGH', 'SAD', 'SURPRISED'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcement_reads" (
        "announcement_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "opened_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_announcement_reads" PRIMARY KEY ("announcement_id", "user_id"),
        CONSTRAINT "FK_announcement_reads_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcements"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_announcement_reads_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcement_comments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "announcement_id" uuid NOT NULL,
        "author_id" uuid,
        "body" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_announcement_comments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_announcement_comments_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcements"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_announcement_comments_author" FOREIGN KEY ("author_id")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcement_comments_announcement"
      ON "announcement_comments" ("announcement_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "announcement_comments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "announcement_reads"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "announcement_reactions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "announcement_targets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "announcements"`);
  }
}
