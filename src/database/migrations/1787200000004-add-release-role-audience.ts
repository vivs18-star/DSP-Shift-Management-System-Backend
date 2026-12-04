import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReleaseRoleAudience1787200000004 implements MigrationInterface {
  name = 'AddReleaseRoleAudience1787200000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "releases"
        ADD COLUMN "target_all_users" boolean NOT NULL DEFAULT true
    `);

    await queryRunner.query(`
      CREATE TABLE "release_role_targets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "release_id" uuid NOT NULL,
        "role_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_release_role_targets" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_release_role_targets_release_role" UNIQUE ("release_id", "role_id"),
        CONSTRAINT "FK_release_role_targets_release" FOREIGN KEY ("release_id")
          REFERENCES "releases"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_release_role_targets_role" FOREIGN KEY ("role_id")
          REFERENCES "roles"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_release_role_targets_role"
      ON "release_role_targets" ("role_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_release_role_targets_role"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "release_role_targets"`);
    await queryRunner.query(
      `ALTER TABLE "releases" DROP COLUMN "target_all_users"`,
    );
  }
}
