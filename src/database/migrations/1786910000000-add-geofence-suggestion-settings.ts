import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddGeofenceSuggestionSettings1786910000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn(
      'organizations',
      'geofence_suggestion_clock_in_count',
    );

    if (!hasColumn) {
      await queryRunner.addColumn(
        'organizations',
        new TableColumn({
          name: 'geofence_suggestion_clock_in_count',
          type: 'int',
          isNullable: false,
          default: 3,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      await queryRunner.hasColumn(
        'organizations',
        'geofence_suggestion_clock_in_count',
      )
    ) {
      await queryRunner.dropColumn(
        'organizations',
        'geofence_suggestion_clock_in_count',
      );
    }
  }
}
