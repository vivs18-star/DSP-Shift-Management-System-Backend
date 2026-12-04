import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { StorageService } from '@shared/storage';
import { FileRecord } from './entities/file-record.entity';
import { FileRelatedEntityType } from './file-related-entity.enum';
import { FilesService } from './files.service';

const ORG = '11111111-1111-1111-1111-111111111111';
const OTHER_ORG = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PATIENT = '22222222-2222-2222-2222-222222222222';
const USER_ID = '33333333-3333-3333-3333-333333333333';
const CC_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const FILE_ID = '66666666-6666-6666-6666-666666666666';
const SHIFT_ID = '88888888-8888-8888-8888-888888888888';

function makeFile(overrides: Partial<FileRecord> = {}): FileRecord {
  return {
    id: FILE_ID,
    orgId: ORG,
    uploadedByUserId: 'uploader',
    relatedEntityType: FileRelatedEntityType.PATIENT,
    relatedEntityId: PATIENT,
    ...overrides,
  } as FileRecord;
}

function payload(
  role: Roles,
  overrides: Partial<AuthTokenPayload> = {},
): AuthTokenPayload {
  return {
    id: USER_ID,
    org_id: ORG,
    role,
    ...overrides,
  };
}

describe('FilesService access and attach', () => {
  const fileRepo = { findOne: jest.fn() };
  const ccRepo = { find: jest.fn(), findOne: jest.fn() };
  const patientRepo = { findOne: jest.fn() };
  const orgUserRepo = { findOne: jest.fn() };
  const orgRepo = { findOne: jest.fn() };
  const ccpRepo = { find: jest.fn(), findOne: jest.fn() };
  const caregiverPatientRepo = { find: jest.fn(), findOne: jest.fn() };
  const visitRepo = { findOne: jest.fn() };

  let service: FilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    fileRepo.findOne.mockResolvedValue(makeFile());
    ccRepo.find.mockResolvedValue([]);
    ccRepo.findOne.mockResolvedValue(null);
    patientRepo.findOne.mockResolvedValue({ id: PATIENT, orgId: ORG });
    orgUserRepo.findOne.mockResolvedValue({ userId: USER_ID, orgId: ORG });
    orgRepo.findOne.mockResolvedValue({ id: ORG });
    ccpRepo.find.mockResolvedValue([]);
    ccpRepo.findOne.mockResolvedValue(null);
    caregiverPatientRepo.find.mockResolvedValue([]);
    caregiverPatientRepo.findOne.mockResolvedValue(null);
    visitRepo.findOne.mockResolvedValue(null);
    service = new FilesService(
      fileRepo as never,
      ccRepo as never,
      patientRepo as never,
      {} as never,
      orgUserRepo as never,
      orgRepo as never,
      {} as never,
      ccpRepo as never,
      caregiverPatientRepo as never,
      visitRepo as never,
      { findOne: jest.fn() } as never,
      {} as unknown as StorageService,
    );
  });

  describe('assertCanAccessFile', () => {
    it('lets Admin access any file in the org without assignment lookups', async () => {
      await expect(
        service.assertCanAccessFile(payload(Roles.ADMIN), makeFile()),
      ).resolves.toBeUndefined();
      expect(ccpRepo.findOne.mock.calls).toHaveLength(0);
      expect(caregiverPatientRepo.findOne.mock.calls).toHaveLength(0);
    });

    it('lets SuperAdmin access any file in the org', async () => {
      await expect(
        service.assertCanAccessFile(payload(Roles.SUPERADMIN), makeFile()),
      ).resolves.toBeUndefined();
      expect(ccpRepo.findOne.mock.calls).toHaveLength(0);
    });

    it('lets an assigned Care Coordinator access a client file', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);
      ccpRepo.findOne.mockResolvedValue({ id: 'link-1' });

      await expect(
        service.assertCanAccessFile(
          payload(Roles.CARE_COORDINATOR),
          makeFile(),
        ),
      ).resolves.toBeUndefined();
      expect(ccpRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            patientId: PATIENT,
          }),
        }),
      );
    });

    it('rejects an unassigned Care Coordinator', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);

      await expect(
        service.assertCanAccessFile(
          payload(Roles.CARE_COORDINATOR),
          makeFile(),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets a Care Coordinator access their own CARE_COORDINATOR file', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);

      await expect(
        service.assertCanAccessFile(
          payload(Roles.CARE_COORDINATOR),
          makeFile({
            relatedEntityType: FileRelatedEntityType.CARE_COORDINATOR,
            relatedEntityId: CC_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('lets a Care Coordinator access a SHIFT file for an assigned client', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);
      visitRepo.findOne.mockResolvedValue({
        id: SHIFT_ID,
        clientId: PATIENT,
        dspId: 'other-dsp',
      });
      ccpRepo.findOne.mockResolvedValue({ id: 'link-1' });

      await expect(
        service.assertCanAccessFile(
          payload(Roles.CARE_COORDINATOR),
          makeFile({
            relatedEntityType: FileRelatedEntityType.SHIFT,
            relatedEntityId: SHIFT_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('rejects a Care Coordinator SHIFT file for an unassigned client', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);
      visitRepo.findOne.mockResolvedValue({
        id: SHIFT_ID,
        clientId: PATIENT,
        dspId: 'other-dsp',
      });

      await expect(
        service.assertCanAccessFile(
          payload(Roles.CARE_COORDINATOR),
          makeFile({
            relatedEntityType: FileRelatedEntityType.SHIFT,
            relatedEntityId: SHIFT_ID,
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects an unassigned DSP', async () => {
      await expect(
        service.assertCanAccessFile(payload(Roles.DSP), makeFile()),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(caregiverPatientRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            clientId: PATIENT,
            userId: USER_ID,
          }),
        }),
      );
    });

    it('lets a DSP access a file they uploaded', async () => {
      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({ uploadedByUserId: USER_ID }),
        ),
      ).resolves.toBeUndefined();
      expect(caregiverPatientRepo.findOne.mock.calls).toHaveLength(0);
    });

    it('lets an assigned DSP access a client file', async () => {
      caregiverPatientRepo.findOne.mockResolvedValue({ id: 'assignment' });

      await expect(
        service.assertCanAccessFile(payload(Roles.DSP), makeFile()),
      ).resolves.toBeUndefined();
    });

    it('lets a DSP access a DSP file bound to their user id', async () => {
      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({
            relatedEntityType: FileRelatedEntityType.DSP,
            relatedEntityId: USER_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('lets a DSP access a USER file bound to their user id', async () => {
      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({
            relatedEntityType: FileRelatedEntityType.USER,
            relatedEntityId: USER_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('lets a DSP access a SHIFT file they worked', async () => {
      visitRepo.findOne.mockResolvedValue({
        id: SHIFT_ID,
        clientId: PATIENT,
        dspId: USER_ID,
      });

      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({
            relatedEntityType: FileRelatedEntityType.SHIFT,
            relatedEntityId: SHIFT_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it('rejects a DSP SHIFT file for another caregiver', async () => {
      visitRepo.findOne.mockResolvedValue({
        id: SHIFT_ID,
        clientId: PATIENT,
        dspId: 'another-dsp',
      });

      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({
            relatedEntityType: FileRelatedEntityType.SHIFT,
            relatedEntityId: SHIFT_ID,
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects a DSP SYSTEM file they did not upload', async () => {
      await expect(
        service.assertCanAccessFile(
          payload(Roles.DSP),
          makeFile({
            relatedEntityType: FileRelatedEntityType.SYSTEM,
            relatedEntityId: ORG,
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('hides files from another organization', async () => {
      await expect(
        service.assertCanAccessFile(
          payload(Roles.ADMIN, { org_id: OTHER_ORG }),
          makeFile(),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('findOneAccessibleForUser', () => {
    it('returns the row for Admin', async () => {
      await expect(
        service.findOneAccessibleForUser(FILE_ID, payload(Roles.ADMIN)),
      ).resolves.toMatchObject({ id: FILE_ID });
    });

    it('throws Forbidden for an unassigned DSP', async () => {
      await expect(
        service.findOneAccessibleForUser(FILE_ID, payload(Roles.DSP)),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('assertCanAttachRelatedEntity', () => {
    it('lets Admin attach to a client in the org', async () => {
      await expect(
        service.assertCanAttachRelatedEntity(
          payload(Roles.ADMIN),
          FileRelatedEntityType.PATIENT,
          PATIENT,
        ),
      ).resolves.toBeUndefined();
    });

    it('lets an assigned Care Coordinator attach to their client', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);
      ccpRepo.findOne.mockResolvedValue({ id: 'link-1' });

      await expect(
        service.assertCanAttachRelatedEntity(
          payload(Roles.CARE_COORDINATOR),
          FileRelatedEntityType.PATIENT,
          PATIENT,
        ),
      ).resolves.toBeUndefined();
    });

    it('rejects an unassigned Care Coordinator attach', async () => {
      ccRepo.find.mockResolvedValue([{ id: CC_ID }]);

      await expect(
        service.assertCanAttachRelatedEntity(
          payload(Roles.CARE_COORDINATOR),
          FileRelatedEntityType.PATIENT,
          PATIENT,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lets a DSP attach to their own DSP record', async () => {
      await expect(
        service.assertCanAttachRelatedEntity(
          payload(Roles.DSP),
          FileRelatedEntityType.DSP,
          USER_ID,
        ),
      ).resolves.toBeUndefined();
    });

    it('rejects a DSP attaching to another DSP', async () => {
      await expect(
        service.assertCanAttachRelatedEntity(
          payload(Roles.DSP),
          FileRelatedEntityType.DSP,
          '99999999-9999-9999-9999-999999999999',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('assertRelatedEntityInOrg', () => {
    it('accepts a SHIFT visit in the org', async () => {
      visitRepo.findOne.mockResolvedValue({ id: SHIFT_ID, orgId: ORG });

      await expect(
        service.assertRelatedEntityInOrg(
          ORG,
          FileRelatedEntityType.SHIFT,
          SHIFT_ID,
        ),
      ).resolves.toBeUndefined();
    });

    it('rejects a missing SHIFT visit', async () => {
      await expect(
        service.assertRelatedEntityInOrg(
          ORG,
          FileRelatedEntityType.SHIFT,
          SHIFT_ID,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects SYSTEM files bound to a different org id', async () => {
      await expect(
        service.assertRelatedEntityInOrg(
          ORG,
          FileRelatedEntityType.SYSTEM,
          OTHER_ORG,
        ),
      ).rejects.toThrow(/Invalid system file binding/);
    });
  });
});
