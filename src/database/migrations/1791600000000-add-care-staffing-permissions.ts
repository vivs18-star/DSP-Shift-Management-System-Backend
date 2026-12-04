import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCareStaffingPermissions1791600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" ADD COLUMN "allow_three_to_one_care" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "allow_one_to_two_care" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "allow_one_to_two_care"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" DROP COLUMN "allow_three_to_one_care"`,
    );
  }
}
