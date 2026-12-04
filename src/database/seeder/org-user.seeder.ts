import { DataSource } from 'typeorm';
import { Seeder } from './seeder.interface';
import { SeederLogger } from '.';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { User } from '@modules/user/entities/user.entity';
import { DEFAULT_ORGANIZATION_NAME, Roles } from '@common/constants';

export class OrgUsersSeeder implements Seeder {
  name = 'OrgUsersSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      SeederLogger.log('Seeding organization users...');

      const orgUserRepository = queryRunner.manager.getRepository(OrgUser);
      const organizationRepository =
        queryRunner.manager.getRepository(Organization);
      const userRepository = queryRunner.manager.getRepository(User);

      const organization = await organizationRepository.findOne({
        where: { name: DEFAULT_ORGANIZATION_NAME },
      });

      if (!organization) {
        SeederLogger.log(
          'Organization not found, skipping organization users seeding...',
        );
        await queryRunner.commitTransaction();
        return;
      }

      const organizationList = await orgUserRepository.count();

      if (organizationList === 0) {
        const users = await userRepository.find();
        if (users.length === 0) {
          SeederLogger.log('No users found to assign to organization...');
        } else {
          const orgUsers = users.map((user) => ({
            userId: user.id,
            orgId: organization.id,
          }));
          await orgUserRepository.save(orgUsers);
          SeederLogger.log(
            `Assigned ${orgUsers.length} user(s) to default organization.`,
          );
        }
      } else {
        SeederLogger.log(
          'Organization users already exist; skipping bulk assign...',
        );
      }

      const usersMissingDefaultOrg = await userRepository
        .createQueryBuilder('u')
        .innerJoin('u.role', 'role')
        .leftJoin(OrgUser, 'ou', 'ou.userId = u.id AND ou.orgId = :orgId', {
          orgId: organization.id,
        })
        .where('role.slug IN (:...slugs)', {
          slugs: [Roles.SUPERADMIN, Roles.ADMIN, Roles.DSP],
        })
        .andWhere('ou.userId IS NULL')
        .getMany();

      if (usersMissingDefaultOrg.length > 0) {
        await orgUserRepository.save(
          usersMissingDefaultOrg.map((user) => ({
            userId: user.id,
            orgId: organization.id,
          })),
        );
        SeederLogger.log(
          `✅ Linked ${usersMissingDefaultOrg.length} user(s) to default organization.`,
        );
      }

      await queryRunner.commitTransaction();
      SeederLogger.log('Organization users seeded successfully!');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding organization users:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
