import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientCareChangeTables1787400000000 implements MigrationInterface {
  name = 'CreateClientCareChangeTables1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE client_care_change_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        client_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        created_by_user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
        change_fields jsonb NOT NULL,
        care_plan_diff jsonb NULL,
        care_plan_hash_before varchar(64) NULL,
        care_plan_hash_after varchar(64) NULL,
        superseded_at timestamptz NULL,
        superseded_by_event_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX idx_client_care_change_events_client_created
        ON client_care_change_events (client_id, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE client_care_change_acknowledgements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        event_id uuid NOT NULL REFERENCES client_care_change_events(id) ON DELETE CASCADE,
        client_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        dsp_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status varchar(20) NOT NULL,
        acknowledged_at timestamptz NULL,
        acknowledged_by_user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
        acknowledged_from_visit_id uuid NULL REFERENCES visits(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX idx_client_care_change_ack_dsp_client_status
        ON client_care_change_acknowledgements (dsp_id, client_id, status)
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_client_care_change_ack_pending_dsp_client
        ON client_care_change_acknowledgements (org_id, dsp_id, client_id)
        WHERE status = 'PENDING'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS client_care_change_acknowledgements`);
    await queryRunner.query(`DROP TABLE IF EXISTS client_care_change_events`);
  }
}
