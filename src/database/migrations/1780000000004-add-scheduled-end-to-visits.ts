import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddScheduledEndToVisits1780000000004 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'visits',
      new TableColumn({
        name: 'scheduled_end_at',
        type: 'timestamp',
        isNullable: true,
        default: null,
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('visits', 'scheduled_end_at');
  }
}
