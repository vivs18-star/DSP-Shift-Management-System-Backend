import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddShiftHandoffColumns1782200000000 implements MigrationInterface {
  name = 'AddShiftHandoffColumns1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN handoff_source_visit_id UUID NULL
    `);
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN handoff_acknowledged_at TIMESTAMP NULL
    `);
    await queryRunner.query(`
      ALTER TABLE visits
      ADD CONSTRAINT fk_visits_handoff_source_visit
      FOREIGN KEY (handoff_source_visit_id)
      REFERENCES visits(id)
      ON DELETE SET NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      DROP CONSTRAINT IF EXISTS fk_visits_handoff_source_visit
    `);
    await queryRunner.query(`
      ALTER TABLE visits DROP COLUMN handoff_acknowledged_at
    `);
    await queryRunner.query(`
      ALTER TABLE visits DROP COLUMN handoff_source_visit_id
    `);
  }
}
