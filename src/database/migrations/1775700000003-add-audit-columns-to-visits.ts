import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditColumnsToVisits1775700000003 implements MigrationInterface {
  name = 'AddAuditColumnsToVisits1775700000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = ['created_by', 'updated_by', 'deleted_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'visits' AND column_name = '${col}'`,
      );
      if (exists.length === 0) {
        await queryRunner.query(
          `ALTER TABLE "visits" ADD "${col}" UUID REFERENCES "users"("id") ON DELETE SET NULL`,
        );
        console.log(`✅ Added ${col} column to visits table`);
      } else {
        console.log(
          `ℹ️ ${col} column already exists in visits table, skipping`,
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columns = ['deleted_by', 'updated_by', 'created_by'];

    for (const col of columns) {
      const exists = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'visits' AND column_name = '${col}'`,
      );
      if (exists.length > 0) {
        await queryRunner.query(`ALTER TABLE "visits" DROP COLUMN "${col}"`);
        console.log(`✅ Dropped ${col} column from visits table`);
      }
    }
  }
}
