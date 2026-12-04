import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { Repository } from 'typeorm';
import { Roles, UserStatus } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { normalizeEmail, normalizePhone } from '@helper/commonHelper';
import { CareCoordinatorService } from '@modules/care-coordinator/care-coordinator.service';
import { CreateCareCoordinatorDto } from '@modules/care-coordinator/dto/create-care-coordinator.dto';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { CreatePatientDto } from '@modules/patient/dto/create-patient.dto';
import { Patient } from '@modules/patient/entities/patient.entity';
import { PatientService } from '@modules/patient/patient.service';
import { CreateUserDto } from '@modules/user/dto/create-user.dto';
import { AuthProvider, User } from '@modules/user/entities/user.entity';
import { UserService } from '@modules/user/user.service';
import { parseCsv } from './csv.util';
import {
  BULK_IMPORT_FILE_TAG,
  getImportTemplate,
  ImportEntity,
  ImportRowValues,
  MAX_IMPORT_ROWS,
  readRowValues,
  resolveHeaders,
} from './import-templates';

export type ImportRowStatus = 'valid' | 'created' | 'skipped' | 'error';

export interface ImportRowResult {
  /** Record number in the CSV, counting the header as row 1. */
  row: number;
  status: ImportRowStatus;
  /** Email (people) or phone (clients) used to match duplicates. */
  identifier: string | null;
  id?: string;
  documentsAttached?: number;
  errors: string[];
  warnings: string[];
}

export interface ImportReport {
  entity: ImportEntity;
  dryRun: boolean;
  totalRows: number;
  valid: number;
  created: number;
  skipped: number;
  failed: number;
  warnings: string[];
  rows: ImportRowResult[];
}

export interface ImportOptions {
  dryRun: boolean;
  /** People only: send the normal invite email instead of creating silently. */
  sendInvites: boolean;
  origin?: string;
}

interface ImportContext {
  orgId: string;
  actor: AuthTokenPayload;
  options: ImportOptions;
  documentsByName: Map<string, Express.Multer.File>;
  usedDocuments: Set<string>;
  /** Lower-case emails of live users (global — user emails are unique system wide). */
  existingUserEmails: Set<string>;
  /** Lower-case care coordinator emails already in the org. */
  existingCoordinatorEmails: Set<string>;
  /** Digits-only client phones already in the org → client id. */
  clientIdsByPhone: Map<string, string>;
  /** Lower-case DSP emails in the org → user id. */
  dspIdsByEmail: Map<string, string>;
  /** Lower-case coordinator emails in the org → coordinator id. */
  coordinatorIdsByEmail: Map<string, string>;
}

interface PreparedRow {
  identifier: string | null;
  errors: string[];
  warnings: string[];
  duplicate: boolean;
  documents: Express.Multer.File[];
  create?: () => Promise<{ id: string }>;
  fileEntityType: FileRelatedEntityType;
}

const QUERY_CHUNK = 1000;

function chunk<T>(items: T[], size = QUERY_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function flattenValidationErrors(errors: ValidationError[]): string[] {
  const out: string[] = [];
  for (const error of errors) {
    if (error.constraints) {
      out.push(...Object.values(error.constraints));
    }
    if (error.children?.length) {
      out.push(...flattenValidationErrors(error.children));
    }
  }
  return out;
}

export function errorMessages(error: unknown): string[] {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'string') return [response];
    const message = (response as { message?: unknown }).message;
    if (Array.isArray(message)) return message.map(String);
    if (typeof message === 'string') return [message];
    return [error.message];
  }
  if (error instanceof Error) return [error.message];
  return ['Unknown error'];
}

async function validateDto<T extends object>(
  cls: new () => T,
  plain: Record<string, unknown>,
): Promise<{ dto: T; errors: string[] }> {
  const dto = plainToInstance(cls, plain);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors: flattenValidationErrors(errors) };
}

function str(values: ImportRowValues, key: string): string | undefined {
  const v = values[key];
  return typeof v === 'string' ? v : undefined;
}

function list(values: ImportRowValues, key: string): string[] {
  const v = values[key];
  return Array.isArray(v) ? v : [];
}

/** Copy only the listed keys that have a value. */
function pick(
  values: ImportRowValues,
  keys: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (values[key] !== undefined) out[key] = values[key];
  }
  return out;
}

@Injectable()
export class BulkImportService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepository: Repository<CareCoordinator>,
    private readonly userService: UserService,
    private readonly careCoordinatorService: CareCoordinatorService,
    private readonly patientService: PatientService,
    private readonly filesService: FilesService,
  ) {}

  async runImport(
    entity: ImportEntity,
    actor: AuthTokenPayload,
    csvFile: Express.Multer.File | undefined,
    documents: Express.Multer.File[],
    options: ImportOptions,
  ): Promise<ImportReport> {
    const orgId = actor.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    if (!csvFile?.buffer?.length) {
      throw new BadRequestException(
        'Upload the CSV file in the "file" field of a multipart request',
      );
    }

    let table: string[][];
    try {
      table = parseCsv(csvFile.buffer.toString('utf8'));
    } catch (error) {
      throw new BadRequestException(errorMessages(error)[0]);
    }
    const [headerRow, ...dataRows] = table;
    if (!headerRow) {
      throw new BadRequestException('The CSV file is empty');
    }
    const headers = resolveHeaders(entity, headerRow);
    if (headers.missingRequired.length) {
      throw new BadRequestException(
        `Missing required column(s): ${headers.missingRequired.join(', ')}. Download the import template for the expected headers.`,
      );
    }
    if (!dataRows.length) {
      throw new BadRequestException('The CSV file has no data rows');
    }
    if (dataRows.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(
        `A single import accepts at most ${MAX_IMPORT_ROWS} rows; split the file and import the parts one after another`,
      );
    }

    const report: ImportReport = {
      entity,
      dryRun: options.dryRun,
      totalRows: dataRows.length,
      valid: 0,
      created: 0,
      skipped: 0,
      failed: 0,
      warnings: headers.unknown.map((h) => `Unknown column "${h}" was ignored`),
      rows: [],
    };

    const documentsByName = new Map<string, Express.Multer.File>();
    for (const doc of documents) {
      const key = doc.originalname.trim().toLowerCase();
      if (documentsByName.has(key)) {
        report.warnings.push(
          `Document "${doc.originalname}" was uploaded more than once; the first copy is used`,
        );
        continue;
      }
      documentsByName.set(key, doc);
    }

    const allValues = dataRows.map((row) =>
      readRowValues(entity, headers, row),
    );
    const ctx = await this.buildContext(entity, orgId, actor, options, {
      allValues,
      documentsByName,
    });

    const seenKeys = new Set<string>();
    for (let i = 0; i < allValues.length; i++) {
      const result = await this.processRow(
        entity,
        ctx,
        allValues[i],
        i + 2,
        seenKeys,
      );
      report.rows.push(result);
      if (result.status === 'valid') report.valid += 1;
      if (result.status === 'created') report.created += 1;
      if (result.status === 'skipped') report.skipped += 1;
      if (result.status === 'error') report.failed += 1;
    }

    for (const [key, doc] of documentsByName) {
      if (!ctx.usedDocuments.has(key)) {
        report.warnings.push(
          `Document "${doc.originalname}" is not referenced by any row and was not stored`,
        );
      }
    }

    return report;
  }

  private async processRow(
    entity: ImportEntity,
    ctx: ImportContext,
    values: ImportRowValues,
    rowNumber: number,
    seenKeys: Set<string>,
  ): Promise<ImportRowResult> {
    const prepared = await this.prepareRow(entity, ctx, values);
    const result: ImportRowResult = {
      row: rowNumber,
      status: 'valid',
      identifier: prepared.identifier,
      errors: [...new Set(prepared.errors)],
      warnings: prepared.warnings,
    };

    if (prepared.identifier) {
      if (seenKeys.has(prepared.identifier)) {
        result.status = 'skipped';
        result.warnings.push(
          `Duplicate of an earlier row in this file (${prepared.identifier})`,
        );
        return result;
      }
      seenKeys.add(prepared.identifier);
    }

    if (result.errors.length) {
      result.status = 'error';
      return result;
    }
    if (prepared.duplicate) {
      result.status = 'skipped';
      result.warnings.push(
        `A record with ${prepared.identifier} already exists; row skipped`,
      );
      return result;
    }

    if (ctx.options.dryRun || !prepared.create) {
      return result;
    }

    let id: string;
    try {
      ({ id } = await prepared.create());
    } catch (error) {
      const messages = errorMessages(error);
      if (
        error instanceof ConflictException &&
        /already exists/i.test(messages[0] ?? '')
      ) {
        result.status = 'skipped';
        result.warnings.push(...messages);
      } else {
        result.status = 'error';
        result.errors.push(...messages);
      }
      return result;
    }

    result.status = 'created';
    result.id = id;
    this.rememberCreated(entity, ctx, values, id);

    if (prepared.documents.length) {
      try {
        const { saved } = await this.filesService.saveUploadedFilesFromMulter({
          orgId: ctx.orgId,
          uploadedByUserId: ctx.actor.id ?? null,
          relatedEntityType: prepared.fileEntityType,
          relatedEntityId: id,
          files: prepared.documents,
          profile: 'documentsAndImages',
          tags: [BULK_IMPORT_FILE_TAG],
        });
        result.documentsAttached = saved.length;
      } catch (error) {
        result.warnings.push(
          `Record created but documents were not attached: ${errorMessages(error).join('; ')}`,
        );
      }
    }

    return result;
  }

  /** Later rows of the same file may not link to it, but keep lookups accurate. */
  private rememberCreated(
    entity: ImportEntity,
    ctx: ImportContext,
    values: ImportRowValues,
    id: string,
  ) {
    const email = normalizeEmail(str(values, 'email'));
    const phone = normalizePhone(str(values, 'phone'));
    if (entity === ImportEntity.DSP && email) {
      ctx.existingUserEmails.add(email);
      ctx.dspIdsByEmail.set(email, id);
    } else if (entity === ImportEntity.RESPONSIBLE_PARTY && email) {
      ctx.existingUserEmails.add(email);
    } else if (entity === ImportEntity.CARE_COORDINATOR && email) {
      ctx.existingCoordinatorEmails.add(email);
      ctx.coordinatorIdsByEmail.set(email, id);
    } else if (entity === ImportEntity.CLIENT && phone) {
      ctx.clientIdsByPhone.set(phone, id);
    }
  }

  private resolveDocuments(
    ctx: ImportContext,
    values: ImportRowValues,
    errors: string[],
  ): Express.Multer.File[] {
    const docs: Express.Multer.File[] = [];
    for (const name of list(values, 'documents')) {
      const key = name.toLowerCase();
      const doc = ctx.documentsByName.get(key);
      if (!doc) {
        errors.push(
          `Document "${name}" was not uploaded with this import (field "documents")`,
        );
        continue;
      }
      ctx.usedDocuments.add(key);
      if (!docs.includes(doc)) docs.push(doc);
    }
    return docs;
  }

  private checkTypedCells(
    entity: ImportEntity,
    values: ImportRowValues,
    errors: string[],
  ) {
    for (const column of getImportTemplate(entity).columns) {
      const v = values[column.key];
      if (typeof v !== 'string') continue;
      if (column.kind === 'boolean') {
        errors.push(`${column.key} must be true or false (got "${v}")`);
      } else if (column.kind === 'number') {
        errors.push(`${column.key} must be a number (got "${v}")`);
      }
    }
  }

  private prepareRow(
    entity: ImportEntity,
    ctx: ImportContext,
    values: ImportRowValues,
  ): Promise<PreparedRow> {
    const errors: string[] = [];
    const warnings: string[] = [];
    this.checkTypedCells(entity, values, errors);
    const documents = this.resolveDocuments(ctx, values, errors);

    switch (entity) {
      case ImportEntity.DSP:
      case ImportEntity.RESPONSIBLE_PARTY:
        return this.preparePersonRow(entity, ctx, values, errors, warnings, {
          documents,
        });
      case ImportEntity.CARE_COORDINATOR:
        return this.prepareCoordinatorRow(ctx, values, errors, warnings, {
          documents,
        });
      case ImportEntity.CLIENT:
        return this.prepareClientRow(ctx, values, errors, warnings, {
          documents,
        });
      default:
        throw new BadRequestException('Unsupported import type');
    }
  }

  private async preparePersonRow(
    entity: ImportEntity.DSP | ImportEntity.RESPONSIBLE_PARTY,
    ctx: ImportContext,
    values: ImportRowValues,
    errors: string[],
    warnings: string[],
    { documents }: { documents: Express.Multer.File[] },
  ): Promise<PreparedRow> {
    const isDsp = entity === ImportEntity.DSP;
    const email = normalizeEmail(str(values, 'email')) || null;
    const plain: Record<string, unknown> = {
      ...pick(values, [
        'firstName',
        'lastName',
        'email',
        'phone',
        'address',
        'city',
        'zipCode',
        'state',
        'county',
      ]),
      role: isDsp ? Roles.DSP : Roles.RESPONSIBLE_PARTY,
      authProvider: AuthProvider.EMAIL,
      status: UserStatus.INVITED,
    };
    if (isDsp) {
      Object.assign(plain, pick(values, ['dateOfBirth', 'allowOneToTwoCare']));
      const gender = str(values, 'gender');
      if (gender) plain.gender = gender.toUpperCase();
    }

    const { dto, errors: dtoErrors } = await validateDto(CreateUserDto, plain);
    errors.push(...dtoErrors);

    if (!isDsp) {
      const clientIds: string[] = [];
      for (const phone of list(values, 'clientPhones')) {
        const clientId = ctx.clientIdsByPhone.get(normalizePhone(phone));
        if (!clientId) {
          errors.push(
            `No client with phone ${phone} exists; import clients first`,
          );
        } else if (!clientIds.includes(clientId)) {
          clientIds.push(clientId);
        }
      }
      dto.clientIds = clientIds;
    }

    const duplicate = Boolean(email && ctx.existingUserEmails.has(email));
    const create = async () => {
      const created = ctx.options.sendInvites
        ? await this.userService.inviteUser(dto, ctx.actor, ctx.options.origin)
        : await this.userService.create(dto, ctx.actor);
      if (!created?.id) {
        throw new BadRequestException('User could not be created');
      }
      return { id: created.id };
    };

    return {
      identifier: email,
      errors,
      warnings,
      duplicate,
      documents,
      create,
      fileEntityType: isDsp
        ? FileRelatedEntityType.DSP
        : FileRelatedEntityType.USER,
    };
  }

  private async prepareCoordinatorRow(
    ctx: ImportContext,
    values: ImportRowValues,
    errors: string[],
    warnings: string[],
    { documents }: { documents: Express.Multer.File[] },
  ): Promise<PreparedRow> {
    const email = normalizeEmail(str(values, 'email')) || null;
    const plain = pick(values, [
      'firstName',
      'lastName',
      'email',
      'phone',
      'address',
      'city',
      'zipCode',
      'state',
      'county',
    ]);
    const type = str(values, 'type');
    if (type) plain.type = type.toUpperCase().replace(/[\s-]+/g, '_');

    const { dto, errors: dtoErrors } = await validateDto(
      CreateCareCoordinatorDto,
      plain,
    );
    errors.push(...dtoErrors);

    return {
      identifier: email,
      errors,
      warnings,
      duplicate: Boolean(email && ctx.existingCoordinatorEmails.has(email)),
      documents,
      create: async () => {
        const res = await this.careCoordinatorService.create(dto, ctx.actor);
        return { id: (res.data as { id: string }).id };
      },
      fileEntityType: FileRelatedEntityType.CARE_COORDINATOR,
    };
  }

  private async prepareClientRow(
    ctx: ImportContext,
    values: ImportRowValues,
    errors: string[],
    warnings: string[],
    { documents }: { documents: Express.Multer.File[] },
  ): Promise<PreparedRow> {
    const phone = normalizePhone(str(values, 'phone')) || null;
    const plain = pick(values, [
      'firstName',
      'lastName',
      'phone',
      'address',
      'buildingNumber',
      'apartmentNumber',
      'county',
      'school',
      'notes',
      'availableHours',
      'monthlyHoursAllocation',
      'dateOfService',
      'availableMiles',
      'monthlyMilesAllocation',
      'mileageAllowed',
      'evvException',
      'allowTwoToOneCare',
      'allowThreeToOneCare',
      'medicationSupportRequired',
      'primaryContactName',
      'primaryContactPhone',
    ]);
    const status = str(values, 'status');
    if (status) plain.status = status.toUpperCase();

    const { dto, errors: dtoErrors } = await validateDto(
      CreatePatientDto,
      plain,
    );
    errors.push(...dtoErrors);

    const dspIds: string[] = [];
    for (const raw of list(values, 'dspEmails')) {
      const dspId = ctx.dspIdsByEmail.get(normalizeEmail(raw));
      if (!dspId) {
        errors.push(`No DSP with email ${raw} exists; import DSPs first`);
      } else if (!dspIds.includes(dspId)) {
        dspIds.push(dspId);
      }
    }
    if (dspIds.length) dto.dspIds = dspIds;

    const ccEmail = str(values, 'careCoordinatorEmail');
    if (ccEmail) {
      const ccId = ctx.coordinatorIdsByEmail.get(normalizeEmail(ccEmail));
      if (!ccId) {
        errors.push(
          `No care coordinator with email ${ccEmail} exists; import care coordinators first`,
        );
      } else {
        dto.careCoordinatorId = ccId;
      }
    }

    return {
      identifier: phone,
      errors,
      warnings,
      duplicate: Boolean(phone && ctx.clientIdsByPhone.has(phone)),
      documents,
      create: async () => {
        const client = await this.patientService.create(dto, ctx.actor);
        return { id: client.id };
      },
      fileEntityType: FileRelatedEntityType.PATIENT,
    };
  }

  private async buildContext(
    entity: ImportEntity,
    orgId: string,
    actor: AuthTokenPayload,
    options: ImportOptions,
    input: {
      allValues: ImportRowValues[];
      documentsByName: Map<string, Express.Multer.File>;
    },
  ): Promise<ImportContext> {
    const { allValues } = input;
    const emails = unique(
      allValues.map((v) => normalizeEmail(str(v, 'email'))),
    );
    const ctx: ImportContext = {
      orgId,
      actor,
      options,
      documentsByName: input.documentsByName,
      usedDocuments: new Set(),
      existingUserEmails: new Set(),
      existingCoordinatorEmails: new Set(),
      clientIdsByPhone: new Map(),
      dspIdsByEmail: new Map(),
      coordinatorIdsByEmail: new Map(),
    };

    if (
      entity === ImportEntity.DSP ||
      entity === ImportEntity.RESPONSIBLE_PARTY
    ) {
      ctx.existingUserEmails = await this.findExistingUserEmails(emails);
    }
    if (entity === ImportEntity.CARE_COORDINATOR) {
      const map = await this.findCoordinatorsByEmail(orgId, emails);
      ctx.existingCoordinatorEmails = new Set(map.keys());
      ctx.coordinatorIdsByEmail = map;
    }
    if (entity === ImportEntity.CLIENT) {
      const phones = unique(
        allValues.map((v) => normalizePhone(str(v, 'phone'))),
      );
      ctx.clientIdsByPhone = await this.findClientsByPhone(orgId, phones);
      ctx.dspIdsByEmail = await this.findDspsByEmail(
        orgId,
        unique(
          allValues.flatMap((v) =>
            list(v, 'dspEmails').map((e) => normalizeEmail(e)),
          ),
        ),
      );
      ctx.coordinatorIdsByEmail = await this.findCoordinatorsByEmail(
        orgId,
        unique(
          allValues.map((v) => normalizeEmail(str(v, 'careCoordinatorEmail'))),
        ),
      );
    }
    if (entity === ImportEntity.RESPONSIBLE_PARTY) {
      ctx.clientIdsByPhone = await this.findClientsByPhone(
        orgId,
        unique(
          allValues.flatMap((v) =>
            list(v, 'clientPhones').map((p) => normalizePhone(p)),
          ),
        ),
      );
    }
    return ctx;
  }

  private async findExistingUserEmails(emails: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const part of chunk(emails)) {
      const rows = await this.userRepository
        .createQueryBuilder('user')
        .where('LOWER(user.email) IN (:...emails)', { emails: part })
        .andWhere('user.deletedAt IS NULL')
        .select(['user.id', 'user.email'])
        .getMany();
      rows.forEach((r) => found.add(normalizeEmail(r.email)));
    }
    return found;
  }

  private async findDspsByEmail(
    orgId: string,
    emails: string[],
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const part of chunk(emails)) {
      const rows = await this.userRepository
        .createQueryBuilder('user')
        .innerJoin('user.role', 'role')
        .innerJoin('user.userOrgs', 'userOrg')
        .where('LOWER(user.email) IN (:...emails)', { emails: part })
        .andWhere('user.deletedAt IS NULL')
        .andWhere('role.slug = :slug', { slug: Roles.DSP })
        .andWhere('userOrg.orgId = :orgId', { orgId })
        .select(['user.id', 'user.email'])
        .getMany();
      rows.forEach((r) => found.set(normalizeEmail(r.email), r.id));
    }
    return found;
  }

  private async findCoordinatorsByEmail(
    orgId: string,
    emails: string[],
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const part of chunk(emails)) {
      const rows = await this.careCoordinatorRepository
        .createQueryBuilder('cc')
        .where('cc.orgId = :orgId', { orgId })
        .andWhere('LOWER(cc.email) IN (:...emails)', { emails: part })
        .andWhere('cc.deletedAt IS NULL')
        .select(['cc.id', 'cc.email'])
        .getMany();
      rows.forEach((r) => found.set(normalizeEmail(r.email), r.id));
    }
    return found;
  }

  private async findClientsByPhone(
    orgId: string,
    phones: string[],
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const part of chunk(phones)) {
      const rows = await this.patientRepository
        .createQueryBuilder('patient')
        .where('patient.orgId = :orgId', { orgId })
        .andWhere('patient.deletedAt IS NULL')
        .andWhere(
          "REGEXP_REPLACE(patient.phone, '[^0-9]', '', 'g') IN (:...phones)",
          { phones: part },
        )
        .select(['patient.id', 'patient.phone'])
        .getMany();
      rows.forEach((r) => found.set(normalizePhone(r.phone), r.id));
    }
    return found;
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
