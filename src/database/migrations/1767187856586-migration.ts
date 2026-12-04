import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class Migration1767187856586 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'visits',
      new TableColumn({
        name: 'draft',
        type: 'boolean',
        isNullable: false,
        default: false,
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('visits', 'draft');
  }
}
