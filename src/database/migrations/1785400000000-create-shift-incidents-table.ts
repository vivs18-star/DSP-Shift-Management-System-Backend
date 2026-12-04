import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftIncidentsTable1785400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS shift_incidents (
        id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id          UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        visit_id        UUID        NOT NULL REFERENCES visits(id)        ON DELETE CASCADE,
        client_id       UUID        REFERENCES patients(id)  ON DELETE SET NULL,
        dsp_id          UUID        REFERENCES users(id)     ON DELETE SET NULL,
        occurred_at     TIMESTAMP   NOT NULL DEFAULT NOW(),
        location        VARCHAR,
        details         TEXT        NOT NULL,
        action_item_id  UUID        REFERENCES action_items(id) ON DELETE SET NULL,
        created_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
        created_at      TIMESTAMP   NOT NULL DEFAULT NOW()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_shift_incidents_visit_id
        ON shift_incidents (visit_id)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_shift_incidents_org_id
        ON shift_incidents (org_id)
    `);

    // ── Allow unlimited MANUAL_INCIDENT_REPORTED alerts per shift ──────
    // The existing partial unique index (org_id, visit_id, alert_type) for
    // type='ALERT' rows would otherwise block a 2nd+ incident report on the
    // same visit. Report Incident is explicitly uncapped, so this alert
    // type is excluded from that dedup index while every other alert type
    // keeps its one-per-visit behavior.
    await queryRunner.query(`
      DROP INDEX IF EXISTS uq_action_items_alert_visit_type
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_action_items_alert_visit_type
        ON action_items (org_id, visit_id, alert_type)
        WHERE type = 'ALERT'
          AND visit_id IS NOT NULL
          AND alert_type IS NOT NULL
          AND alert_type <> 'MANUAL_INCIDENT_REPORTED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS uq_action_items_alert_visit_type
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_action_items_alert_visit_type
        ON action_items (org_id, visit_id, alert_type)
        WHERE type = 'ALERT' AND visit_id IS NOT NULL AND alert_type IS NOT NULL
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS shift_incidents`);
  }
}
