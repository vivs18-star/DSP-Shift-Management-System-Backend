import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditColumnsToPatients1775700000002 implements MigrationInterface {
  name = 'AddAuditColumnsToPatients1775700000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = ['created_by', 'updated_by', 'deleted_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'patients' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "patients" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} column to patients table`);
      } else {
        console.log(
          `ℹ️ ${col} column already exists in patients table, skipping`,
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columns = ['deleted_by', 'updated_by', 'created_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'patients' AND column_name = '${col}'`,
      );
      if (exists.length > 0) {
        await queryRunner.query(`ALTER TABLE "patients" DROP COLUMN "${col}"`);
        console.log(`✅ Dropped ${col} column from patients table`);
      }
    }
  }
}
