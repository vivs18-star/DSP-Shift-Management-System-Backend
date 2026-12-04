import { DataSource } from 'typeorm';
import { Seeder } from './seeder.interface';
import { SeederLogger } from '.';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Roles } from '@common/constants';
import {
  assignUnityAdminToDsp,
  ensureUnityAdminClient,
} from '@modules/patient/unity-admin-client';

/** Ensures the system Unity Admin client exists after local seed:run. */
export class UnityAdminClientSeeder implements Seeder {
  name = 'UnityAdminClientSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Seeding Unity Admin system clients...');

      const organizationRepository =
        queryRunner.manager.getRepository(Organization);
      const patientRepository = queryRunner.manager.getRepository(Patient);
      const caregiverRepository =
        queryRunner.manager.getRepository(CaregiverPatient);
      const userRepository = queryRunner.manager.getRepository(User);

      const organizations = await organizationRepository.find();
      for (const organization of organizations) {
        await ensureUnityAdminClient(patientRepository, organization.id);

        const dspUsers = await userRepository
          .createQueryBuilder('users')
          .innerJoin('users.role', 'role')
          .innerJoin('users.userOrgs', 'orgUsers', 'orgUsers.orgId = :orgId', {
            orgId: organization.id,
          })
          .where('role.slug = :slug', { slug: Roles.DSP })
          .getMany();

        for (const dsp of dspUsers) {
          await assignUnityAdminToDsp(
            patientRepository,
            caregiverRepository,
            organization.id,
            dsp.id,
          );
        }
      }

      await queryRunner.commitTransaction();
      SeederLogger.log('Unity Admin system clients seeded.');
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding Unity Admin system clients:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
