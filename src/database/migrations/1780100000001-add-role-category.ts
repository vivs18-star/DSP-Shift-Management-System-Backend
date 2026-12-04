import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRoleCategory1780100000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "roles" ADD COLUMN "category" varchar(20) NOT NULL DEFAULT 'EMPLOYEE'`,
    );

    await queryRunner.query(
      `UPDATE "roles" SET "category" = 'SYSTEM' WHERE "is_system" = true`,
    );

    await queryRunner.query(
      `UPDATE "roles" SET "category" = 'SYSTEM' WHERE "slug" IN ('SUPERADMIN', 'ADMIN', 'DSP', 'CARE_COORDINATOR')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "roles" DROP COLUMN "category"`);
  }
}
