import { BadRequestException } from '@nestjs/common';
import type { AuthTokenPayload } from '@common/types';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { BulkImportService } from './bulk-import.service';
import { ImportEntity } from './import-templates';

/* The package ships ESM that Jest cannot require (see user.controller-roles.spec). */
jest.mock('@nestjs/mapped-types', () => ({
  PartialType: (base: unknown) => base,
}));

type Rows = Array<Record<string, unknown>>;

function queryBuilder(rows: Rows) {
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(rows),
  };
  return qb;
}

function upload(name: string, content: string | Buffer): Express.Multer.File {
  return {
    originalname: name,
    buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'),
  } as Express.Multer.File;
}

const PDF = Buffer.from('%PDF-1.4 test');

const actor: AuthTokenPayload = {
  id: 'admin-1',
  org_id: 'org-1',
  role: 'ADMIN',
};

const DSP_HEADER =
  'firstName*,lastName*,email*,phone*,address*,city*,zipCode*,state*,county,gender*,dateOfBirth*,allowOneToTwoCare,documents';

function dspRow(email: string, documents = '') {
  return `Jane,Doe,${email},+1 503-555-0101,1 Main St,Portland,97201,Oregon,,female,1990-04-21,no,${documents}`;
}

function build(opts: {
  users?: Rows;
  patients?: Rows;
  coordinators?: Rows;
}) {
  const userRepository = {
    createQueryBuilder: jest.fn(() => queryBuilder(opts.users ?? [])),
  };
  const patientRepository = {
    createQueryBuilder: jest.fn(() => queryBuilder(opts.patients ?? [])),
  };
  const careCoordinatorRepository = {
    createQueryBuilder: jest.fn(() => queryBuilder(opts.coordinators ?? [])),
  };
  const userService = {
    create: jest.fn().mockResolvedValue({ id: 'user-new' }),
    inviteUser: jest.fn().mockResolvedValue({ id: 'user-invited' }),
  };
  const careCoordinatorService = {
    create: jest.fn().mockResolvedValue({ data: { id: 'cc-new' } }),
  };
  const patientService = {
    create: jest.fn().mockResolvedValue({ id: 'client-new' }),
  };
  const filesService = {
    saveUploadedFilesFromMulter: jest
      .fn()
      .mockResolvedValue({ saved: [{ id: 'file-1' }] }),
  };
  const service = new BulkImportService(
    userRepository as any,
    patientRepository as any,
    careCoordinatorRepository as any,
    userService as any,
    careCoordinatorService as any,
    patientService as any,
    filesService as any,
  );
  return { service, userService, patientService, filesService };
}

describe('BulkImportService', () => {
  it('rejects a CSV that is missing required columns', async () => {
    const { service } = build({});
    await expect(
      service.runImport(
        ImportEntity.DSP,
        actor,
        upload('dsp.csv', 'firstName,lastName\nJane,Doe\n'),
        [],
        { dryRun: true, sendInvites: false },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('dry run reports valid, invalid and duplicate rows without writing', async () => {
    const { service, userService } = build({
      users: [{ id: 'u-old', email: 'Existing@Example.com' }],
    });
    const csv = [
      DSP_HEADER,
      dspRow('jane@example.com'),
      dspRow(''),
      dspRow('existing@example.com'),
      dspRow('JANE@example.com'),
    ].join('\n');

    const report = await service.runImport(
      ImportEntity.DSP,
      actor,
      upload('dsp.csv', csv),
      [],
      { dryRun: true, sendInvites: false },
    );

    expect(userService.create).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      dryRun: true,
      totalRows: 4,
      valid: 1,
      created: 0,
      skipped: 2,
      failed: 1,
    });
    expect(report.rows.map((r) => [r.row, r.status])).toEqual([
      [2, 'valid'],
      [3, 'error'],
      [4, 'skipped'],
      [5, 'skipped'],
    ]);
    expect(report.rows[1].errors.join(' ')).toMatch(/email/);
  });

  it('creates DSPs and attaches the documents named in the row', async () => {
    const { service, userService, filesService } = build({});
    const csv = [DSP_HEADER, dspRow('jane@example.com', 'ID.pdf')].join(
      '\n',
    );

    const report = await service.runImport(
      ImportEntity.DSP,
      actor,
      upload('dsp.csv', csv),
      [upload('id.pdf', PDF), upload('unused.pdf', PDF)],
      { dryRun: false, sendInvites: false },
    );

    expect(userService.create).toHaveBeenCalledTimes(1);
    const [dto] = userService.create.mock.calls[0];
    expect(dto).toMatchObject({
      email: 'jane@example.com',
      role: 'DSP',
      gender: 'FEMALE',
      allowOneToTwoCare: false,
    });
    expect(filesService.saveUploadedFilesFromMulter).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-1',
        relatedEntityType: FileRelatedEntityType.DSP,
        relatedEntityId: 'user-new',
        files: [expect.objectContaining({ originalname: 'id.pdf' })],
      }),
    );
    expect(report.created).toBe(1);
    expect(report.rows[0]).toMatchObject({
      status: 'created',
      id: 'user-new',
      documentsAttached: 1,
    });
    expect(report.warnings.join(' ')).toMatch(/unused\.pdf/);
  });

  it('uses the invite flow when sendInvites is set', async () => {
    const { service, userService } = build({});
    const csv = [DSP_HEADER, dspRow('jane@example.com')].join('\n');

    await service.runImport(
      ImportEntity.DSP,
      actor,
      upload('dsp.csv', csv),
      [],
      { dryRun: false, sendInvites: true, origin: 'https://app.example' },
    );

    expect(userService.create).not.toHaveBeenCalled();
    expect(userService.inviteUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'jane@example.com' }),
      actor,
      'https://app.example',
    );
  });

  it('links clients to imported DSPs and rejects unknown coordinators', async () => {
    const { service, patientService } = build({
      users: [{ id: 'dsp-1', email: 'jane@example.com' }],
    });
    const csv = [
      'firstName*,lastName*,phone*,address*,availableHours*,mileageAllowed,dspEmails,careCoordinatorEmail,legacyId',
      'Alex,Smith,+1 503-555-0103,456 Oak Ave,40,true,Jane@Example.com,,A1',
      'Bo,Smith,+1 503-555-0104,457 Oak Ave,10,,,nobody@example.com,A2',
      'Cy,Smith,+1 503-555-0105,458 Oak Ave,many,,,,A3',
    ].join('\n');

    const report = await service.runImport(
      ImportEntity.CLIENT,
      actor,
      upload('clients.csv', csv),
      [],
      { dryRun: false, sendInvites: false },
    );

    expect(patientService.create).toHaveBeenCalledTimes(1);
    expect(patientService.create.mock.calls[0][0]).toMatchObject({
      firstName: 'Alex',
      availableHours: 40,
      mileageAllowed: true,
      dspIds: ['dsp-1'],
    });
    expect(report.rows.map((r) => r.status)).toEqual([
      'created',
      'error',
      'error',
    ]);
    expect(report.rows[1].errors.join(' ')).toMatch(/care coordinator/);
    expect(report.rows[2].errors.join(' ')).toMatch(/availableHours/);
    expect(report.warnings).toEqual(['Unknown column "legacyId" was ignored']);
  });
});
