import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CareAvailabilityService } from './care-availability.service';
import { UpsertCareAvailabilityDto } from './dto/upsert-care-availability.dto';

const ORG = 'org-1';
const USER = 'user-1';
const PROFILE = 'profile-1';

const baseDto = (
  overrides: Partial<UpsertCareAvailabilityDto> = {},
): UpsertCareAvailabilityDto => ({
  acceptingNewClients: true,
  emergencyShiftCoverage: false,
  ableToTransport: false,
  hasOwnVehicle: false,
  medicationManagement: false,
  medicalEquipment: false,
  pbspSupport: false,
  oisCertification: false,
  aboutMe: 'Hello',
  selections: [],
  ...overrides,
});

const config = (
  id: string,
  category: string,
  label: string,
  deletedAt: Date | null = null,
) => ({ id, orgId: ORG, category, label, deletedAt });

describe('CareAvailabilityService', () => {
  let userRepo: { findOne: jest.Mock };
  let profileRepo: { findOne: jest.Mock; manager: { transaction: jest.Mock } };
  let selectionRepo: { find: jest.Mock };
  let configRepo: { find: jest.Mock };
  let tx: {
    findOne: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
    insert: jest.Mock;
  };
  let service: CareAvailabilityService;

  beforeEach(() => {
    userRepo = {
      findOne: jest.fn().mockResolvedValue({ id: USER, role: { slug: 'DSP' } }),
    };
    tx = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest
        .fn()
        .mockImplementation((_entity, row) =>
          Promise.resolve({ id: PROFILE, ...row }),
        ),
      delete: jest.fn().mockResolvedValue(undefined),
      insert: jest.fn().mockResolvedValue(undefined),
    };
    profileRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      manager: {
        transaction: jest.fn((cb: (m: typeof tx) => Promise<unknown>) =>
          cb(tx),
        ),
      },
    };
    selectionRepo = { find: jest.fn().mockResolvedValue([]) };
    configRepo = { find: jest.fn().mockResolvedValue([]) };
    service = new CareAvailabilityService(
      userRepo as never,
      profileRepo as never,
      selectionRepo as never,
      configRepo as never,
    );
  });

  describe('getForUser', () => {
    it('returns 404 when the user is not in the org', async () => {
      userRepo.findOne.mockResolvedValue(null);
      await expect(service.getForUser(ORG, USER)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects non-DSP users', async () => {
      userRepo.findOne.mockResolvedValue({ id: USER, role: { slug: 'ADMIN' } });
      await expect(service.getForUser(ORG, USER)).rejects.toThrow(
        'Care availability is only for DSPs',
      );
    });

    it('returns false booleans, null aboutMe and no selections without a profile', async () => {
      await expect(service.getForUser(ORG, USER)).resolves.toEqual({
        acceptingNewClients: false,
        emergencyShiftCoverage: false,
        ableToTransport: false,
        hasOwnVehicle: false,
        medicationManagement: false,
        medicalEquipment: false,
        pbspSupport: false,
        oisCertification: false,
        aboutMe: null,
        selections: [],
      });
    });

    it('maps selections and flags soft-deleted configs as retired', async () => {
      profileRepo.findOne.mockResolvedValue({
        id: PROFILE,
        acceptingNewClients: true,
        oisCertification: true,
        aboutMe: 'Hi',
      });
      selectionRepo.find.mockResolvedValue([
        {
          systemConfigId: 'c1',
          weekday: null,
          explanation: null,
          systemConfig: config('c1', 'CARE_LANGUAGE', 'Spanish', new Date()),
        },
        {
          systemConfigId: 'c2',
          weekday: 'MONDAY',
          explanation: 'x',
          systemConfig: config('c2', 'CARE_TIME_RANGE', 'Morning'),
        },
      ]);
      const result = await service.getForUser(ORG, USER);
      expect(selectionRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { profileId: PROFILE },
          relations: ['systemConfig'],
          withDeleted: true,
        }),
      );
      expect(result.acceptingNewClients).toBe(true);
      expect(result.aboutMe).toBe('Hi');
      expect(result.selections).toEqual([
        {
          systemConfigId: 'c1',
          category: 'CARE_LANGUAGE',
          label: 'Spanish',
          weekday: null,
          explanation: null,
          retired: true,
        },
        {
          systemConfigId: 'c2',
          category: 'CARE_TIME_RANGE',
          label: 'Morning',
          weekday: 'MONDAY',
          explanation: 'x',
          retired: false,
        },
      ]);
    });
  });

  describe('replaceForUser', () => {
    it('rejects a newly selected retired option', async () => {
      configRepo.find.mockResolvedValue([
        config('c1', 'CARE_LANGUAGE', 'Spanish', new Date()),
      ]);
      await expect(
        service.replaceForUser(
          ORG,
          USER,
          baseDto({ selections: [{ systemConfigId: 'c1' }] }),
        ),
      ).rejects.toThrow(
        new BadRequestException('That option is no longer available'),
      );
      expect(profileRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('saves an already-selected retired option', async () => {
      profileRepo.findOne.mockResolvedValueOnce({ id: PROFILE });
      selectionRepo.find.mockResolvedValueOnce([{ systemConfigId: 'c1' }]);
      configRepo.find.mockResolvedValue([
        config('c1', 'CARE_LANGUAGE', 'Spanish', new Date()),
      ]);
      await service.replaceForUser(
        ORG,
        USER,
        baseDto({ selections: [{ systemConfigId: 'c1' }] }),
      );
      expect(tx.delete).toHaveBeenCalled();
      const rows = tx.insert.mock.calls[0][1] as Array<{
        systemConfigId: string;
      }>;
      expect(rows.map((r) => r.systemConfigId)).toEqual(['c1']);
    });

    it('drops OIS rows when certification is false', async () => {
      configRepo.find.mockResolvedValue([
        config('ois', 'CARE_OIS_LEVEL', 'Level 1'),
        config('lang', 'CARE_LANGUAGE', 'Spanish'),
      ]);
      await service.replaceForUser(
        ORG,
        USER,
        baseDto({
          oisCertification: false,
          selections: [{ systemConfigId: 'ois' }, { systemConfigId: 'lang' }],
        }),
      );
      const rows = tx.insert.mock.calls[0][1] as Array<{
        systemConfigId: string;
      }>;
      expect(rows.map((r) => r.systemConfigId)).toEqual(['lang']);
    });

    it('replaces rows for the profile and creates the profile when missing', async () => {
      configRepo.find.mockResolvedValue([
        config('lang', 'CARE_LANGUAGE', 'Spanish'),
      ]);
      await service.replaceForUser(
        ORG,
        USER,
        baseDto({ selections: [{ systemConfigId: 'lang' }] }),
      );
      expect(tx.save.mock.calls[0][1]).toMatchObject({
        orgId: ORG,
        userId: USER,
        acceptingNewClients: true,
        aboutMe: 'Hello',
      });
      expect(tx.delete.mock.calls[0][1]).toEqual({ profileId: PROFILE });
      expect(tx.insert.mock.calls[0][1]).toEqual([
        expect.objectContaining({
          profileId: PROFILE,
          systemConfigId: 'lang',
          weekday: null,
          explanation: null,
        }),
      ]);
    });

    it('skips insert for an empty selection list', async () => {
      await service.replaceForUser(ORG, USER, baseDto());
      expect(tx.delete).toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    });
  });
});
