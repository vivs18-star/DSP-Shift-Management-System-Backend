import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftMedicalProfessionalVisits1791400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS shift_medical_professional_visits (
        id                        UUID        PRIMARY KEY,
        org_id                    UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        visit_id                  UUID        NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        professional_type         VARCHAR(32) NOT NULL,
        other_professional_type   VARCHAR(120),
        visited_at                TIMESTAMPTZ NOT NULL,
        reason                    TEXT        NOT NULL,
        created_by_user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        client_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at                TIMESTAMPTZ
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_shift_med_prof_visits_visit_id
        ON shift_medical_professional_visits (visit_id)
      WHERE deleted_at IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_shift_med_prof_visits_org_id
        ON shift_medical_professional_visits (org_id)
      WHERE deleted_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_shift_med_prof_visits_org_id`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_shift_med_prof_visits_visit_id`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS shift_medical_professional_visits`,
    );
  }
}
