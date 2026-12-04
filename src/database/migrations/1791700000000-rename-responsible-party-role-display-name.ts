import { MigrationInterface, QueryRunner } from 'typeorm';

/** User-facing role label: Responsible Party → Designated Representative */
export class RenameResponsiblePartyRoleDisplayName1791700000000 implements MigrationInterface {
  name = 'RenameResponsiblePartyRoleDisplayName1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE roles
      SET name = 'Designated Representative'
      WHERE slug = 'RESPONSIBLE_PARTY'
        AND name = 'Responsible Party'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE roles
      SET name = 'Responsible Party'
      WHERE slug = 'RESPONSIBLE_PARTY'
        AND name = 'Designated Representative'
    `);
  }
}
