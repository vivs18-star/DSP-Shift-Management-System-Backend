import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1768996109751 implements MigrationInterface {
  name = 'Migration1768996109751';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patients" RENAME COLUMN "name" TO "first_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" RENAME COLUMN "primary_address" TO "address"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" ADD "last_name" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" ADD "phone" character varying`,
    );
    await queryRunner.query(`ALTER TABLE "patients" ADD "notes" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "patients" DROP COLUMN "notes"`);
    await queryRunner.query(`ALTER TABLE "patients" DROP COLUMN "phone"`);
    await queryRunner.query(`ALTER TABLE "patients" DROP COLUMN "last_name"`);
    await queryRunner.query(
      `ALTER TABLE "patients" RENAME COLUMN "address" TO "primary_address"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" RENAME COLUMN "first_name" TO "name"`,
    );
  }
}
