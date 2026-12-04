import { BadRequestException } from '@nestjs/common';
import { Roles } from '@common/constants';
import { PatientService } from './patient.service';

describe('PatientService responsible party helpers', () => {
  const orgId = 'org-1';

  function buildService(userRows: { id: string }[]) {
    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(userRows),
    };
    const userRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };
    const responsiblePartyPatientRepository = {
      find: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      }),
    };

    // Private fields/methods — cast for focused unit coverage of sync/validation.
    const service = Object.create(PatientService.prototype) as any;
    service.userRepository = userRepository;
    service.responsiblePartyPatientRepository =
      responsiblePartyPatientRepository;
    return { service, userRepository, responsiblePartyPatientRepository };
  }

  it('rejects wrong-role or cross-org responsible party ids', async () => {
    const { service } = buildService([{ id: 'rp-1' }]);

    await expect(
      service.assertOrgResponsiblePartyIds(orgId, ['rp-1', 'rp-2']),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts org-scoped responsible party ids', async () => {
    const { service, userRepository } = buildService([
      { id: 'rp-1' },
      { id: 'rp-2' },
    ]);

    await expect(
      service.assertOrgResponsiblePartyIds(orgId, ['rp-1', 'rp-2']),
    ).resolves.toBeUndefined();

    expect(userRepository.createQueryBuilder).toHaveBeenCalled();
    const qb = userRepository.createQueryBuilder.mock.results[0].value;
    expect(qb.andWhere).toHaveBeenCalledWith('role.slug = :slug', {
      slug: Roles.RESPONSIBLE_PARTY,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('userOrg.orgId = :orgId', {
      orgId,
    });
  });

  it('syncs links with the sensitive-information flag', async () => {
    const { service, responsiblePartyPatientRepository } = buildService([
      { id: 'rp-1' },
    ]);

    await service.syncResponsiblePartyAssignments(
      'patient-1',
      orgId,
      ['rp-1'],
      true,
      'actor-1',
    );

    expect(responsiblePartyPatientRepository.save).toHaveBeenCalledWith([
      {
        clientId: 'patient-1',
        userId: 'rp-1',
        accessToSensitiveInformation: true,
      },
    ]);
  });
});
