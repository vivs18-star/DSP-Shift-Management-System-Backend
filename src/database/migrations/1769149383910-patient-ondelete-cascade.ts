import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1769149383910 implements MigrationInterface {
  name = 'Migration1769149383910';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" ADD CONSTRAINT "FK_926002c2ffb4c567714fb901cf0" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" ADD CONSTRAINT "FK_b61f554b21db49cb3619a9dedd3" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" DROP CONSTRAINT "FK_b61f554b21db49cb3619a9dedd3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "caregiver_patient" DROP CONSTRAINT "FK_926002c2ffb4c567714fb901cf0"`,
    );
  }
}
