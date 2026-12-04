import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';
import { DataSource } from 'typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';

type SeedRow = {
  name: string;
  isRequired: boolean;
  sortOrder: number;
};

const DEFAULT_CLIENT_FILE_TYPES: SeedRow[] = [
  { name: 'ISP', isRequired: true, sortOrder: 1 },
  { name: 'Risk Plan', isRequired: true, sortOrder: 2 },
  { name: 'Care Plan', isRequired: true, sortOrder: 3 },
  { name: 'Other', isRequired: false, sortOrder: 4 },
];

export class ClientFileTypesSeeder implements Seeder {
  name = 'ClientFileTypesSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Checking and seeding client file types...');
      const organizationRepository =
        queryRunner.manager.getRepository(Organization);
      const clientFileTypeRepository =
        queryRunner.manager.getRepository(ClientFileType);

      const organizations = await organizationRepository.find({
        select: ['id'],
      });
      if (!organizations.length) {
        SeederLogger.log(
          'No organizations found; skipping client file type seed.',
        );
        await queryRunner.rollbackTransaction();
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      let changedCount = 0;

      for (const org of organizations) {
        for (const seed of DEFAULT_CLIENT_FILE_TYPES) {
          const existing = await clientFileTypeRepository
            .createQueryBuilder('cft')
            .where('cft.org_id = :orgId', { orgId: org.id })
            .andWhere('LOWER(cft.name) = LOWER(:name)', { name: seed.name })
            .andWhere('cft.deleted_at IS NULL')
            .getOne();

          if (!existing) {
            await clientFileTypeRepository.save(
              clientFileTypeRepository.create({
                orgId: org.id,
                name: seed.name,
                effectiveDate: today,
                expirationDate: null,
                isRequired: seed.isRequired,
                isActive: true,
                sortOrder: seed.sortOrder,
              }),
            );
            changedCount += 1;
            continue;
          }

          const needsUpdate =
            existing.sortOrder !== seed.sortOrder || !existing.isActive;
          if (needsUpdate) {
            await clientFileTypeRepository.update(
              { id: existing.id },
              {
                sortOrder: seed.sortOrder,
                isActive: true,
              },
            );
            changedCount += 1;
          }
        }
      }

      await queryRunner.commitTransaction();
      SeederLogger.log(
        changedCount > 0
          ? `Client file types seeded/updated (${changedCount} changes).`
          : 'Client file types already seeded; no changes needed.',
      );
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding client file types:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
