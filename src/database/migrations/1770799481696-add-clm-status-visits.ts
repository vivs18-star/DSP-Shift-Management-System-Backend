import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1770799481696 implements MigrationInterface {
  name = 'Migration1770799481696';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visits" ADD "status" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN "status"`);
  }
}
