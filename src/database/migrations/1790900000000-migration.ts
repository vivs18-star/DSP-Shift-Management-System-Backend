import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1790900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" ADD "lives_with_client" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" DROP COLUMN "lives_with_client"`,
    );
  }
}
