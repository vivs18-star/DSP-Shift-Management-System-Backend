import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1768975451730 implements MigrationInterface {
  name = 'Migration1768975451730';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE "caregiver_patient" ("patient_id" uuid NOT NULL, "user_id" uuid NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_3f73b414c038f6ec1482c382cd2" PRIMARY KEY ("patient_id", "user_id"))',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_04cc7f4e4e0add96771d31c15b" ON "caregiver_patient" ("patient_id")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_69d5db03c361e1c683e18551b1" ON "caregiver_patient" ("user_id")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_69d5db03c361e1c683e18551b1"');
    await queryRunner.query('DROP INDEX "IDX_04cc7f4e4e0add96771d31c15b"');
    await queryRunner.query('DROP TABLE "caregiver_patient"');
  }
}
