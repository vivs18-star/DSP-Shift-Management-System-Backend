import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddCompletedShiftsLockTimer1780000000014 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumns('organizations', [
      new TableColumn({
        name: 'completed_shifts_lock_value',
        type: 'int',
        isNullable: true,
      }),
      new TableColumn({
        name: 'completed_shifts_lock_unit',
        type: 'varchar',
        length: '16',
        isNullable: true,
      }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumns('organizations', [
      'completed_shifts_lock_value',
      'completed_shifts_lock_unit',
    ]);
  }
}
