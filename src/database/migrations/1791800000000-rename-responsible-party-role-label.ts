import { MigrationInterface, QueryRunner } from 'typeorm';

/** Ensures RESPONSIBLE_PARTY role display name is Designated Representative. */
export class RenameResponsiblePartyRoleLabel1791800000000 implements MigrationInterface {
  name = 'RenameResponsiblePartyRoleLabel1791800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE roles
      SET name = 'Designated Representative'
      WHERE slug = 'RESPONSIBLE_PARTY'
        AND name IS DISTINCT FROM 'Designated Representative'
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
