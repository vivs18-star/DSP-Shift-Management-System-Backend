import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1767710717719 implements MigrationInterface {
  name = 'Migration1767710717719';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "visits" ADD "file_paths" text array`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN "file_paths"`);
  }
}
