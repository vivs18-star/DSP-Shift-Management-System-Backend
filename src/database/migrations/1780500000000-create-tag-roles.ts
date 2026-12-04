import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Which roles may use a tag in pickers (System Settings).
 * Distinct from tag_assignments, which attach tags to users, care coordinators, patients,
 * or default role inheritance (Roles & Permissions).
 */
export class CreateTagRoles1780500000000 implements MigrationInterface {
  name = 'CreateTagRoles1780500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tag_roles'`,
    );
    if (exists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "tag_roles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "tag_id" uuid NOT NULL,
        "role_id" uuid NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tag_roles" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tag_roles_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_tag_roles_tag" FOREIGN KEY ("tag_id")
          REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_tag_roles_role" FOREIGN KEY ("role_id")
          REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_tag_roles_org_id" ON "tag_roles" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tag_roles_tag_id" ON "tag_roles" ("tag_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tag_roles_role_id" ON "tag_roles" ("role_id")`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_tag_roles_org_tag_role"
      ON "tag_roles" ("org_id", "tag_id", "role_id")
    `);
    console.log('✅ Created tag_roles table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tag_roles'`,
    );
    if (exists.length > 0) {
      await queryRunner.query(`DROP TABLE "tag_roles"`);
    }
  }
}
