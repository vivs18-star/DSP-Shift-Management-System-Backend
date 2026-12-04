import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `groups` and `group_members` tables for the Groups feature.
 * Groups are org-scoped and support soft-delete.
 */
export class CreateGroupsTables1776700000000 implements MigrationInterface {
  name = 'CreateGroupsTables1776700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---------- groups ----------
    const groupsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'groups'`,
    );
    if (groupsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "groups" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "name" character varying(100) NOT NULL,
          "description" text,
          "status" character varying(20) NOT NULL DEFAULT 'active',
          "org_id" uuid NOT NULL,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          "created_by" uuid,
          "updated_by" uuid,
          "deleted_by" uuid,
          CONSTRAINT "PK_groups" PRIMARY KEY ("id"),
          CONSTRAINT "FK_groups_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_groups_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_groups_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
          CONSTRAINT "FK_groups_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_groups_org_id" ON "groups" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_groups_deleted_at" ON "groups" ("deleted_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_groups_org_status_active" ON "groups" ("org_id", "status") WHERE "deleted_at" IS NULL`,
      );
      console.log('✅ Created groups table');
    }

    // ---------- group_members ----------
    const membersExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'group_members'`,
    );
    if (membersExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "group_members" (
          "group_id" uuid NOT NULL,
          "user_id" uuid NOT NULL,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "created_by" uuid,
          CONSTRAINT "PK_group_members" PRIMARY KEY ("group_id", "user_id"),
          CONSTRAINT "FK_group_members_group" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_group_members_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_group_members_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_group_members_user_id" ON "group_members" ("user_id")`,
      );
      console.log('✅ Created group_members table');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const membersExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'group_members'`,
    );
    if (membersExists.length > 0) {
      await queryRunner.query(`DROP TABLE "group_members"`);
    }

    const groupsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'groups'`,
    );
    if (groupsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "groups"`);
    }

    console.log('✅ Reverted groups tables migration');
  }
}
