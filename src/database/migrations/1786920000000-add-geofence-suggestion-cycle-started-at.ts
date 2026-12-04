import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddGeofenceSuggestionCycleStartedAt1786920000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn(
      'organizations',
      'geofence_suggestion_cycle_started_at',
    );

    if (!hasColumn) {
      await queryRunner.addColumn(
        'organizations',
        new TableColumn({
          name: 'geofence_suggestion_cycle_started_at',
          type: 'timestamp',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      await queryRunner.hasColumn(
        'organizations',
        'geofence_suggestion_cycle_started_at',
      )
    ) {
      await queryRunner.dropColumn(
        'organizations',
        'geofence_suggestion_cycle_started_at',
      );
    }
  }
}
