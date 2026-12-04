import { MigrationInterface, QueryRunner } from 'typeorm';

export class ConvertMileageClaimsToTasks1786500000002 implements MigrationInterface {
  name = 'ConvertMileageClaimsToTasks1786500000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Mileage review is admin work, so the item belongs in the Tasks tab.
    await queryRunner.query(`
      UPDATE action_items
         SET type        = 'TASK',
             task_type   = 'SHIFT',
             task_source = 'SYSTEM',
             task_key    = 'MILEAGE_CLAIM:' || visit_id
       WHERE alert_type = 'MILEAGE_CLAIM_SUBMITTED'
         AND visit_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE action_items
         SET type        = 'ALERT',
             task_type   = NULL,
             task_source = NULL,
             task_key    = NULL
       WHERE alert_type = 'MILEAGE_CLAIM_SUBMITTED'
    `);
  }
}
