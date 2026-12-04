import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakePhoneRequired1780200000000 implements MigrationInterface {
  name = 'MakePhoneRequired1780200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "users" SET "phone" = '' WHERE "phone" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "phone" SET NOT NULL`,
    );

    await queryRunner.query(
      `UPDATE "care_coordinators" SET "phone" = '' WHERE "phone" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "care_coordinators" ALTER COLUMN "phone" SET NOT NULL`,
    );

    await queryRunner.query(
      `UPDATE "patients" SET "phone" = '' WHERE "phone" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "patients" ALTER COLUMN "phone" SET NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "phone" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "care_coordinators" ALTER COLUMN "phone" DROP NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "patients" ALTER COLUMN "phone" DROP NOT NULL`,
    );
  }
}
