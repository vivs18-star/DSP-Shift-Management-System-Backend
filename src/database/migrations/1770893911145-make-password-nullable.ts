import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakePasswordNullable1770893911145 implements MigrationInterface {
  name = 'MakePasswordNullable1770893911145';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Make password column nullable to support invited users without passwords
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "password" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert password column to NOT NULL
    // Note: This will fail if there are any NULL passwords in the database
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "password" SET NOT NULL`,
    );
  }
}
