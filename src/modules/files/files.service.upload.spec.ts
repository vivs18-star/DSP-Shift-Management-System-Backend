import { BadRequestException } from '@nestjs/common';
import { StorageService } from '@shared/storage';
import { FilesService, toUploadedFileRecord } from './files.service';
import { FileRelatedEntityType } from './file-related-entity.enum';
import { FileRecord } from './entities/file-record.entity';

const ORG = '11111111-1111-1111-1111-111111111111';
const PATIENT = '22222222-2222-2222-2222-222222222222';
const USER = '33333333-3333-3333-3333-333333333333';
const PARENT = '44444444-4444-4444-4444-444444444444';
const DOC = '55555555-5555-5555-5555-555555555555';

const PDF_BODY = Buffer.concat([
  Buffer.from('%PDF-1.4\n'),
  Buffer.alloc(32, 0),
]);

function multerPdf(
  overrides: Partial<Express.Multer.File> = {},
): Express.Multer.File {
  return {
    fieldname: 'files',
    originalname: 'care-plan.pdf',
    encoding: '7bit',
    mimetype: 'application/pdf',
    size: PDF_BODY.length,
    buffer: PDF_BODY,
    stream: undefined as never,
    destination: '',
    filename: '',
    path: '',
    ...overrides,
  };
}

describe('FilesService.saveUploadedFilesFromMulter', () => {
  const storage = {
    putObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  const fileRepo = {
    create: jest.fn((row: Partial<FileRecord>) => ({
      ...row,
      id: 'saved-id',
      createdAt: new Date('2026-08-25T00:00:00.000Z'),
    })),
    save: jest.fn((row: FileRecord) => Promise.resolve(row)),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const clientFileTypeRepo = { findOne: jest.fn() };

  let service: FilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    storage.putObject.mockResolvedValue(undefined);
    storage.deleteObject.mockResolvedValue(undefined);
    clientFileTypeRepo.findOne.mockResolvedValue(null);
    service = new FilesService(
      fileRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      clientFileTypeRepo as never,
      {} as never,
      {} as never,
      {} as never,
      { findOne: jest.fn() } as never,
      storage as unknown as StorageService,
    );
  });

  it('puts the object then inserts a files row with that storage key', async () => {
    const { saved } = await service.saveUploadedFilesFromMulter({
      orgId: ORG,
      uploadedByUserId: USER,
      relatedEntityType: FileRelatedEntityType.PATIENT,
      relatedEntityId: PATIENT,
      files: [multerPdf()],
      profile: 'documentsAndImages',
    });

    expect(storage.putObject).toHaveBeenCalledTimes(1);
    const putKey = storage.putObject.mock.calls[0][0].key as string;
    expect(putKey).toMatch(new RegExp(`^client/${ORG}/${PATIENT}/.+\\.pdf$`));
    expect(fileRepo.save).toHaveBeenCalledTimes(1);
    expect(saved[0].storagePath).toBe(putKey);
    expect(saved[0].originalFilename).toBe('care-plan.pdf');
    expect(saved[0].byteSize).toBe(PDF_BODY.length);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('deletes the stored object when the DB insert fails', async () => {
    fileRepo.save.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.saveUploadedFilesFromMulter({
        orgId: ORG,
        uploadedByUserId: USER,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: PATIENT,
        files: [multerPdf()],
        profile: 'documentsAndImages',
      }),
    ).rejects.toThrow('db down');

    const putKey = storage.putObject.mock.calls[0][0].key as string;
    expect(storage.deleteObject).toHaveBeenCalledWith(putKey);
  });

  it('rejects invalid magic bytes without putting an object', async () => {
    await expect(
      service.saveUploadedFilesFromMulter({
        orgId: ORG,
        uploadedByUserId: USER,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: PATIENT,
        files: [
          multerPdf({
            buffer: Buffer.from('not-a-pdf'),
            originalname: 'x.txt',
          }),
        ],
        profile: 'documentsAndImages',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(storage.putObject).not.toHaveBeenCalled();
    expect(fileRepo.save).not.toHaveBeenCalled();
  });

  it('returns no rows when the multipart list is empty', async () => {
    const { saved } = await service.saveUploadedFilesFromMulter({
      orgId: ORG,
      uploadedByUserId: USER,
      relatedEntityType: FileRelatedEntityType.PATIENT,
      relatedEntityId: PATIENT,
      files: [],
      profile: 'documentsAndImages',
    });
    expect(saved).toEqual([]);
    expect(storage.putObject).not.toHaveBeenCalled();
  });

  it('stores SHIFT files under the shift/ prefix', async () => {
    const { saved } = await service.saveUploadedFilesFromMulter({
      orgId: ORG,
      uploadedByUserId: USER,
      relatedEntityType: FileRelatedEntityType.SHIFT,
      relatedEntityId: PATIENT,
      files: [multerPdf()],
      profile: 'documentsAndImages',
    });
    expect(saved[0].storagePath).toMatch(
      new RegExp(`^shift/${ORG}/${PATIENT}/.+\\.pdf$`),
    );
  });
});

describe('toUploadedFileRecord', () => {
  it('maps files columns onto the POST /files/upload contract', () => {
    const createdAt = new Date('2026-08-25T00:00:00.000Z');
    expect(
      toUploadedFileRecord({
        id: 'saved-id',
        originalFilename: 'care-plan.pdf',
        storagePath: `client/${ORG}/${PATIENT}/abc.pdf`,
        mimeType: 'application/pdf',
        byteSize: 12,
        uploadedByUserId: USER,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: PATIENT,
        createdAt,
      } as FileRecord),
    ).toEqual({
      id: 'saved-id',
      filename: 'care-plan.pdf',
      storageKey: `client/${ORG}/${PATIENT}/abc.pdf`,
      mimeType: 'application/pdf',
      size: 12,
      uploadedBy: USER,
      associatedEntityType: FileRelatedEntityType.PATIENT,
      associatedEntityId: PATIENT,
      createdAt,
    });
  });
});

describe('FilesService.createNewVersionFromMulter', () => {
  const storage = {
    putObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  const fileRepo = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const clientFileTypeRepo = { findOne: jest.fn() };

  let service: FilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    storage.putObject.mockResolvedValue(undefined);
    storage.deleteObject.mockResolvedValue(undefined);
    fileRepo.findOne.mockResolvedValue({
      id: PARENT,
      documentId: DOC,
      orgId: ORG,
      relatedEntityType: FileRelatedEntityType.PATIENT,
      relatedEntityId: PATIENT,
      documentType: 'ISP',
      clientFileTypeId: null,
      effectiveDate: '2026-08-25',
      expiresAt: '2027-08-25',
      tags: [],
    });
    fileRepo.createQueryBuilder.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ max: '1' }),
    });
    service = new FilesService(
      fileRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      clientFileTypeRepo as never,
      {} as never,
      {} as never,
      {} as never,
      { findOne: jest.fn() } as never,
      storage as unknown as StorageService,
    );
  });

  it('deletes the stored object when the version transaction fails', async () => {
    fileRepo.manager.transaction.mockRejectedValue(new Error('tx failed'));

    await expect(
      service.createNewVersionFromMulter({
        orgId: ORG,
        uploadedByUserId: USER,
        parentFileId: PARENT,
        file: multerPdf(),
        profile: 'documentsAndImages',
      }),
    ).rejects.toThrow('tx failed');

    expect(storage.putObject).toHaveBeenCalledTimes(1);
    const putKey = storage.putObject.mock.calls[0][0].key as string;
    expect(storage.deleteObject).toHaveBeenCalledWith(putKey);
  });

  it('marks previous versions not current then inserts the next version', async () => {
    const txUpdate = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    fileRepo.manager.transaction.mockImplementation(
      async (
        work: (em: {
          createQueryBuilder: () => typeof txUpdate;
          create: jest.Mock;
          save: jest.Mock;
        }) => Promise<FileRecord>,
      ) => {
        const em = {
          createQueryBuilder: jest.fn(() => txUpdate),
          create: jest.fn((_cls: unknown, row: FileRecord) => row),
          save: jest.fn((row: FileRecord) =>
            Promise.resolve({ ...row, id: 'version-2' }),
          ),
        };
        return work(em);
      },
    );

    const saved = await service.createNewVersionFromMulter({
      orgId: ORG,
      uploadedByUserId: USER,
      parentFileId: PARENT,
      file: multerPdf(),
      profile: 'documentsAndImages',
    });

    expect(saved.versionNumber).toBe(2);
    expect(saved.versionLabel).toBe('v2');
    expect(saved.isCurrent).toBe(true);
    expect(saved.documentId).toBe(DOC);
    expect(storage.deleteObject).not.toHaveBeenCalled();
    expect(txUpdate.set).toHaveBeenCalledWith({ isCurrent: false });
  });
});
