import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { FileRelatedEntityType } from './file-related-entity.enum';
import { DirectUploadService } from './direct-upload.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { FileRecord } from './entities/file-record.entity';

const ORG = '11111111-1111-1111-1111-111111111111';
const PATIENT = '22222222-2222-2222-2222-222222222222';
const FILE_ID = '66666666-6666-6666-6666-666666666666';

const admin: AuthTokenPayload = {
  id: 'admin-1',
  org_id: ORG,
  role: Roles.ADMIN,
};

const multerFile = {
  originalname: 'care-plan.pdf',
  mimetype: 'application/pdf',
} as Express.Multer.File;

const savedRow = {
  id: FILE_ID,
  originalFilename: 'care-plan.pdf',
  storagePath: `client/${ORG}/${PATIENT}/abc.pdf`,
  mimeType: 'application/pdf',
  byteSize: 12,
  uploadedByUserId: admin.id,
  relatedEntityType: FileRelatedEntityType.PATIENT,
  relatedEntityId: PATIENT,
  createdAt: new Date('2026-08-25T00:00:00.000Z'),
} as FileRecord;

describe('FilesController upload contract', () => {
  const filesService = {
    assertCanAttachRelatedEntity: jest.fn(),
    saveUploadedFilesFromMulter: jest.fn(),
  };

  let controller: FilesController;

  beforeEach(() => {
    jest.clearAllMocks();
    filesService.assertCanAttachRelatedEntity.mockResolvedValue(undefined);
    filesService.saveUploadedFilesFromMulter.mockResolvedValue({
      saved: [savedRow],
    });
    controller = new FilesController(
      filesService as unknown as FilesService,
      {} as DirectUploadService,
    );
  });

  it('POST /files returns uploaded count and ids', async () => {
    const result = await controller.uploadAdmin(admin, [multerFile], {
      relatedEntityType: FileRelatedEntityType.PATIENT,
      relatedEntityId: PATIENT,
    });

    expect(result.data).toEqual({
      uploaded: 1,
      fileIds: [FILE_ID],
    });
    expect(filesService.assertCanAttachRelatedEntity).toHaveBeenCalledWith(
      admin,
      FileRelatedEntityType.PATIENT,
      PATIENT,
    );
  });

  it('POST /files/upload returns mapped file records', async () => {
    const result = await controller.uploadAdminRecords(admin, [multerFile], {
      relatedEntityType: FileRelatedEntityType.PATIENT,
      relatedEntityId: PATIENT,
    });

    expect(result.data).toEqual([
      expect.objectContaining({
        id: FILE_ID,
        filename: 'care-plan.pdf',
        storageKey: `client/${ORG}/${PATIENT}/abc.pdf`,
        size: 12,
        associatedEntityType: FileRelatedEntityType.PATIENT,
        associatedEntityId: PATIENT,
      }),
    ]);
  });

  it('binds SYSTEM uploads to the caller org id', async () => {
    await controller.uploadAdmin(admin, [multerFile], {
      relatedEntityType: FileRelatedEntityType.SYSTEM,
    });

    expect(filesService.assertCanAttachRelatedEntity).toHaveBeenCalledWith(
      admin,
      FileRelatedEntityType.SYSTEM,
      ORG,
    );
    expect(filesService.saveUploadedFilesFromMulter).toHaveBeenCalledWith(
      expect.objectContaining({
        relatedEntityType: FileRelatedEntityType.SYSTEM,
        relatedEntityId: ORG,
      }),
    );
  });

  it('rejects PATIENT uploads without relatedEntityId', async () => {
    await expect(
      controller.uploadAdmin(admin, [multerFile], {
        relatedEntityType: FileRelatedEntityType.PATIENT,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(filesService.saveUploadedFilesFromMulter).not.toHaveBeenCalled();
  });

  it('GET /files/buckets returns type buckets', async () => {
    const listTypeBuckets = jest.fn().mockResolvedValue([
      {
        relatedEntityType: FileRelatedEntityType.DSP,
        fileCount: 2,
        recordCount: 1,
      },
    ]);
    (filesService as { listTypeBuckets: jest.Mock }).listTypeBuckets =
      listTypeBuckets;

    const result = await controller.listBuckets(admin, { search: 'dsp' });

    expect(listTypeBuckets).toHaveBeenCalledWith(admin, { search: 'dsp' });
    expect(result.data).toEqual([
      {
        relatedEntityType: FileRelatedEntityType.DSP,
        fileCount: 2,
        recordCount: 1,
      },
    ]);
  });

  it('GET /files/record-buckets returns record buckets', async () => {
    const payload = {
      data: [],
      total: 0,
      page: 1,
      limit: 24,
    };
    const listRecordBuckets = jest.fn().mockResolvedValue(payload);
    (filesService as { listRecordBuckets: jest.Mock }).listRecordBuckets =
      listRecordBuckets;

    const result = await controller.listRecordBuckets(admin, {
      relatedEntityType: FileRelatedEntityType.DSP,
    });

    expect(listRecordBuckets).toHaveBeenCalledWith(admin, {
      relatedEntityType: FileRelatedEntityType.DSP,
    });
    expect(result.data).toEqual(payload);
  });

  it('rejects uploads when the user has no org', async () => {
    await expect(
      controller.uploadAdmin({ id: 'x', role: Roles.ADMIN }, [multerFile], {
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: PATIENT,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
