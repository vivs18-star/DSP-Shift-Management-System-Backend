import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowUnlimitedNewBehaviorPresentedAlerts1786900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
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
          AND alert_type <> 'NEW_BEHAVIOR_PRESENTED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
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
}
