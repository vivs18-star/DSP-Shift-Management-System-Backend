import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';
import { DataSource } from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Group, GroupStatus } from '@modules/group/entities/group.entity';
import { TECHNICAL_SUPPORT_GROUP_NAME } from '@modules/support-tickets/constants/support-ticket.constants';

/**
 * Idempotent seeder: ensures each org has an empty "Technical Support" group.
 * Safe for testing and production — find-or-create by org + name, never deletes.
 */
export class TechnicalSupportGroupSeeder implements Seeder {
  name = 'TechnicalSupportGroupSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Checking and seeding Technical Support groups...');
      const organizationRepository =
        queryRunner.manager.getRepository(Organization);
      const groupRepository = queryRunner.manager.getRepository(Group);

      const organizations = await organizationRepository.find({
        select: ['id'],
      });
      if (!organizations.length) {
        SeederLogger.log(
          'No organizations found; skipping Technical Support group seed.',
        );
        await queryRunner.rollbackTransaction();
        return;
      }

      let createdCount = 0;

      for (const org of organizations) {
        const existing = await groupRepository
          .createQueryBuilder('g')
          .where('g.org_id = :orgId', { orgId: org.id })
          .andWhere('LOWER(g.name) = LOWER(:name)', {
            name: TECHNICAL_SUPPORT_GROUP_NAME,
          })
          .andWhere('g.deleted_at IS NULL')
          .getOne();

        if (existing) {
          if ((existing.status as GroupStatus) !== GroupStatus.ACTIVE) {
            existing.status = GroupStatus.ACTIVE;
            await groupRepository.save(existing);
          }
          continue;
        }

        await groupRepository.save(
          groupRepository.create({
            orgId: org.id,
            name: TECHNICAL_SUPPORT_GROUP_NAME,
            description:
              'Queue for technical support tickets. Assign tickets here to open a GitHub issue. Members can be added later.',
            status: GroupStatus.ACTIVE,
          }),
        );
        createdCount += 1;
      }

      await queryRunner.commitTransaction();
      SeederLogger.log(
        createdCount > 0
          ? `Technical Support group seeded for ${createdCount} organization(s).`
          : 'Technical Support group already present for all organizations; no changes needed.',
      );
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding Technical Support group:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
