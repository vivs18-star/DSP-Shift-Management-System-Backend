import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateActionItemsTable1780000000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS action_items (
        id                UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
        org_id            UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        type              VARCHAR      NOT NULL DEFAULT 'ALERT',
        alert_type        VARCHAR,
        title             VARCHAR      NOT NULL,
        details           TEXT,
        visit_id          UUID         REFERENCES visits(id)   ON DELETE SET NULL,
        dsp_id            UUID         REFERENCES users(id)    ON DELETE SET NULL,
        client_id         UUID         REFERENCES patients(id) ON DELETE SET NULL,
        assigned_to_id    UUID         REFERENCES users(id)    ON DELETE SET NULL,
        assigned_group_id UUID         REFERENCES groups(id)   ON DELETE SET NULL,
        priority          VARCHAR      NOT NULL DEFAULT 'MEDIUM',
        status            VARCHAR      NOT NULL DEFAULT 'PENDING',
        acknowledged_by   UUID,
        acknowledged_at   TIMESTAMP,
        created_at        TIMESTAMP    NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMP    NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_action_item_visit_alert UNIQUE (org_id, visit_id, alert_type)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS action_items`);
  }
}
