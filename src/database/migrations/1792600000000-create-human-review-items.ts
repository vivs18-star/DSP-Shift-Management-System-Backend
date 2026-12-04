import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Human Review Queue (#283): table for items that wait for a person, plus
 * HUMAN_REVIEW RBAC rows. Admin/SuperAdmin get full access, Care
 * Coordinators may view, create and decide; every other role is denied.
 */
export class CreateHumanReviewItems1792600000000 implements MigrationInterface {
  name = 'CreateHumanReviewItems1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "human_review_items" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "item_type" varchar(30) NOT NULL,
        "source_type" varchar(60) NOT NULL,
        "source_id" uuid NULL,
        "title" varchar(200) NOT NULL,
        "summary" text NULL,
        "payload" jsonb NULL,
        "priority" varchar(20) NOT NULL DEFAULT 'MEDIUM',
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "submitted_by_id" uuid NULL,
        "assigned_to_id" uuid NULL,
        "assigned_by_id" uuid NULL,
        "assigned_at" TIMESTAMP NULL,
        "decided_by_id" uuid NULL,
        "decided_at" TIMESTAMP NULL,
        "decision_note" text NULL,
        "due_at" TIMESTAMP NULL,
        "history" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "FK_human_review_items_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_human_review_items_submitted_by"
          FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id")
          ON DELETE SET NULL,
        CONSTRAINT "FK_human_review_items_assigned_to"
          FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id")
          ON DELETE SET NULL,
        CONSTRAINT "FK_human_review_items_decided_by"
          FOREIGN KEY ("decided_by_id") REFERENCES "users"("id")
          ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_human_review_items_org_status"
      ON "human_review_items" ("org_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_human_review_items_org_assignee"
      ON "human_review_items" ("org_id", "assigned_to_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_human_review_items_org_source"
      ON "human_review_items" ("org_id", "source_type", "source_id")
    `);

    const roles: Array<{ id: string; slug: string }> = await queryRunner.query(
      `SELECT id, slug FROM "roles" WHERE slug IN ('SUPERADMIN', 'ADMIN', 'CARE_COORDINATOR')`,
    );
    for (const role of roles) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM "role_permissions" WHERE "role_id" = $1 AND "module" = $2`,
        [role.id, 'HUMAN_REVIEW'],
      );
      if (exists.length > 0) continue;
      const canDelete = role.slug !== 'CARE_COORDINATOR';
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "module", "can_view", "can_create", "can_edit", "can_delete")
         VALUES ($1, $2, true, true, true, $3)`,
        [role.id, 'HUMAN_REVIEW', canDelete],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "module" = 'HUMAN_REVIEW'`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_human_review_items_org_source"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_human_review_items_org_assignee"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_human_review_items_org_status"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "human_review_items"`);
  }
}
