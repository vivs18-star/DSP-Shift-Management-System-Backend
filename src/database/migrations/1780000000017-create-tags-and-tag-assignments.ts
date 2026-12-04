import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `tags` and `tag_assignments` for org-scoped labels and subject assignments.
 * Both tables use soft-delete (`deleted_at`). Unique constraints apply only to active rows
 * (partial indexes WHERE deleted_at IS NULL) so labels/assignments can be re-created after delete.
 */
export class CreateTagsAndTagAssignments1780000000013 implements MigrationInterface {
  name = 'CreateTagsAndTagAssignments1780000000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tagsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tags'`,
    );
    if (tagsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "tags" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "org_id" uuid NOT NULL,
          "label" character varying(100) NOT NULL,
          "expiration_days" integer,
          "is_active" boolean NOT NULL DEFAULT true,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          CONSTRAINT "PK_tags" PRIMARY KEY ("id"),
          CONSTRAINT "FK_tags_org" FOREIGN KEY ("org_id")
            REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_tags_org_id" ON "tags" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tags_deleted_at" ON "tags" ("deleted_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tags_org_active" ON "tags" ("org_id") WHERE "deleted_at" IS NULL`,
      );
      await queryRunner.query(`
        CREATE UNIQUE INDEX "UQ_tags_org_label"
        ON "tags" ("org_id", "label")
        WHERE "deleted_at" IS NULL
      `);
      console.log('✅ Created tags table');
    }

    const assignmentsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tag_assignments'`,
    );
    if (assignmentsExists.length === 0) {
      await queryRunner.query(`
        CREATE TABLE "tag_assignments" (
          "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
          "org_id" uuid NOT NULL,
          "tag_id" uuid NOT NULL,
          "subject_type" character varying(32) NOT NULL,
          "subject_id" uuid NOT NULL,
          "attached_at" TIMESTAMP NOT NULL DEFAULT now(),
          "expires_at" TIMESTAMP WITH TIME ZONE,
          "deleted_at" TIMESTAMP WITH TIME ZONE,
          CONSTRAINT "PK_tag_assignments" PRIMARY KEY ("id"),
          CONSTRAINT "FK_tag_assignments_org" FOREIGN KEY ("org_id")
            REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
          CONSTRAINT "FK_tag_assignments_tag" FOREIGN KEY ("tag_id")
            REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        )
      `);
      await queryRunner.query(
        `CREATE INDEX "IDX_tag_assignments_org_id" ON "tag_assignments" ("org_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tag_assignments_tag_id" ON "tag_assignments" ("tag_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tag_assignments_expires_at" ON "tag_assignments" ("expires_at")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tag_assignments_subject" ON "tag_assignments" ("subject_type", "subject_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_tag_assignments_deleted_at" ON "tag_assignments" ("deleted_at")`,
      );
      await queryRunner.query(`
        CREATE UNIQUE INDEX "UQ_tag_assignments_org_tag_subject"
        ON "tag_assignments" ("org_id", "tag_id", "subject_type", "subject_id")
        WHERE "deleted_at" IS NULL
      `);
      console.log('✅ Created tag_assignments table');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const assignmentsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tag_assignments'`,
    );
    if (assignmentsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "tag_assignments"`);
    }

    const tagsExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tags'`,
    );
    if (tagsExists.length > 0) {
      await queryRunner.query(`DROP TABLE "tags"`);
    }

    console.log('✅ Reverted tags and tag_assignments tables migration');
  }
}
