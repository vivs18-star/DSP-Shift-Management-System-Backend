import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddSystemSettingsToOrganization1767335261000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumns('organizations', [
      new TableColumn({
        name: 'geofence_tolerance',
        type: 'int',
        isNullable: true,
      }),
      new TableColumn({
        name: 'data_retention',
        type: 'int',
        isNullable: true,
      }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumns('organizations', [
      'geofence_tolerance',
      'data_retention',
    ]);
  }
}
