import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftCarePlanSnapshots1781400200000 implements MigrationInterface {
  name = 'CreateShiftCarePlanSnapshots1781400200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE shift_care_plan_snapshots (
        id uuid PRIMARY KEY,
        visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        client_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        source_care_plan_labels_hash varchar(64) NOT NULL,
        source_care_plan_version varchar(32),
        created_at timestamp NOT NULL DEFAULT now(),
        created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        deleted_at timestamp
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX shift_care_plan_snapshots_visit_unique_idx
        ON shift_care_plan_snapshots (visit_id)
        WHERE deleted_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_snapshots_client_created_idx
        ON shift_care_plan_snapshots (client_id, created_at DESC)
        WHERE deleted_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS shift_care_plan_snapshots CASCADE`,
    );
  }
}
