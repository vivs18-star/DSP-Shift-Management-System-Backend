import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFamilySystemRole1786400000000 implements MigrationInterface {
  name = 'AddFamilySystemRole1786400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "roles" ("name", "slug", "is_system", "category")
       SELECT 'Family', 'FAMILY', true, 'SYSTEM'
       WHERE NOT EXISTS (
         SELECT 1 FROM "roles" WHERE "slug" = 'FAMILY'
       )`,
    );

    await queryRunner.query(
      `UPDATE "roles"
       SET "is_system" = true, "category" = 'SYSTEM'
       WHERE "slug" = 'FAMILY'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "roles" WHERE "slug" = 'FAMILY'`);
  }
}
