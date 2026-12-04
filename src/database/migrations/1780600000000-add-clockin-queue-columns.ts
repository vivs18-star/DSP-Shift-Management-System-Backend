import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddClockinQueueColumns1780600000000 implements MigrationInterface {
  name = 'AddClockinQueueColumns1780600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'visits',
      new TableColumn({
        name: 'activated_at',
        type: 'timestamp',
        isNullable: true,
        default: null,
      }),
    );

    await queryRunner.addColumn(
      'visits',
      new TableColumn({
        name: 'queue_position',
        type: 'int',
        isNullable: true,
        default: null,
      }),
    );

    await queryRunner.addColumn(
      'patients',
      new TableColumn({
        name: 'allow_two_to_one_care',
        type: 'boolean',
        default: false,
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('patients', 'allow_two_to_one_care');
    await queryRunner.dropColumn('visits', 'queue_position');
    await queryRunner.dropColumn('visits', 'activated_at');
  }
}
