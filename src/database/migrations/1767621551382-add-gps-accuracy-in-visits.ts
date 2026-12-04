import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1767621551382 implements MigrationInterface {
  name = 'Migration1767621551382';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "visits" ADD "gps_accuracy" NUMERIC`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN "gps_accuracy"`);
  }
}
