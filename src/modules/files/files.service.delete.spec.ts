import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { StorageService } from '@shared/storage';
import { FilesService } from './files.service';

const ORG = '11111111-1111-1111-1111-111111111111';
const FILE_ID = '66666666-6666-6666-6666-666666666666';
const DOC = '77777777-7777-7777-7777-777777777777';
const USER = '33333333-3333-3333-3333-333333333333';

const admin: AuthTokenPayload = {
  id: USER,
  org_id: ORG,
  role: Roles.ADMIN,
};

describe('FilesService.softRemoveForOrg', () => {
  const storage = {
    deleteObject: jest.fn(),
  };
  const updateQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };
  const fileRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    createQueryBuilder: jest.fn(() => updateQb),
  };
  const caregiverPatientRepo = { findOne: jest.fn() };

  let service: FilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    storage.deleteObject.mockResolvedValue(undefined);
    updateQb.execute.mockResolvedValue({ affected: 2 });
    fileRepo.createQueryBuilder.mockReturnValue(updateQb);
    caregiverPatientRepo.findOne.mockResolvedValue(null);
    service = new FilesService(
      fileRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      caregiverPatientRepo as never,
      {} as never,
      { findOne: jest.fn() } as never,
      storage as unknown as StorageService,
    );
  });

  it('deletes every version object then soft-deletes the DB rows', async () => {
    fileRepo.findOne.mockResolvedValue({
      id: FILE_ID,
      orgId: ORG,
      documentId: DOC,
    });
    fileRepo.find.mockResolvedValue([
      { id: FILE_ID, storagePath: 'client/org/v1.pdf' },
      { id: 'v2', storagePath: 'client/org/v2.pdf' },
    ]);

    await service.softRemoveForOrg(FILE_ID, admin);

    expect(storage.deleteObject.mock.calls).toEqual([
      ['client/org/v1.pdf'],
      ['client/org/v2.pdf'],
    ]);
    expect(updateQb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        deletedBy: USER,
        deletedAt: expect.any(Date),
      }),
    );
    expect(updateQb.where).toHaveBeenCalledWith('document_id = :docId', {
      docId: DOC,
    });
    expect(updateQb.andWhere).toHaveBeenCalledWith('org_id = :orgId', {
      orgId: ORG,
    });
    expect(updateQb.andWhere).toHaveBeenCalledWith('deleted_at IS NULL');
  });

  it('deletes a shared storage key only once', async () => {
    fileRepo.findOne.mockResolvedValue({
      id: FILE_ID,
      orgId: ORG,
      documentId: DOC,
    });
    fileRepo.find.mockResolvedValue([
      { id: FILE_ID, storagePath: 'client/org/same.pdf' },
      { id: 'v2', storagePath: 'client/org/same.pdf' },
    ]);

    await service.softRemoveForOrg(FILE_ID, admin);

    expect(storage.deleteObject.mock.calls).toEqual([['client/org/same.pdf']]);
    expect(updateQb.execute).toHaveBeenCalledTimes(1);
  });

  it('does not soft-delete when storage delete fails', async () => {
    fileRepo.findOne.mockResolvedValue({
      id: FILE_ID,
      orgId: ORG,
      documentId: DOC,
    });
    fileRepo.find.mockResolvedValue([
      { id: FILE_ID, storagePath: 'client/org/v1.pdf' },
    ]);
    storage.deleteObject.mockRejectedValue(new Error('s3 down'));

    await expect(service.softRemoveForOrg(FILE_ID, admin)).rejects.toThrow(
      's3 down',
    );
    expect(updateQb.execute.mock.calls).toHaveLength(0);
  });

  it('throws when the file is already gone', async () => {
    fileRepo.findOne.mockResolvedValue(null);
    await expect(
      service.softRemoveForOrg(FILE_ID, admin),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.deleteObject.mock.calls).toHaveLength(0);
  });

  it('does not delete storage when a DSP cannot access the file', async () => {
    fileRepo.findOne.mockResolvedValue({
      id: FILE_ID,
      orgId: ORG,
      documentId: DOC,
      uploadedByUserId: 'someone-else',
      relatedEntityType: 'PATIENT',
      relatedEntityId: '22222222-2222-2222-2222-222222222222',
    });
    const dsp: AuthTokenPayload = {
      id: USER,
      org_id: ORG,
      role: Roles.DSP,
    };

    await expect(service.softRemoveForOrg(FILE_ID, dsp)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(storage.deleteObject.mock.calls).toHaveLength(0);
    expect(updateQb.execute.mock.calls).toHaveLength(0);
  });
});
