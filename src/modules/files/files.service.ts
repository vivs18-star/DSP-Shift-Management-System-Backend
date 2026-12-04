import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Roles } from '@common/constants';
import { AuthTokenPayload, CommonPaginationResponse } from '@common/types';
import { validateBufferMagicBytes } from '@common/utils/file-magic-bytes';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { TrainingContent } from '@modules/training-hub/entities/training-content.entity';
import { buildStorageKey, StorageService } from '@shared/storage';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Brackets, In, IsNull, Repository, SelectQueryBuilder } from 'typeorm';
import type { ListFilesQueryDto } from './dto/list-files-query.dto';
import { FileRecord } from './entities/file-record.entity';
import {
  type FileRecordBucket,
  type FileRecordBucketMatch,
  type FileTypeBucket,
  parseFileRelatedEntityType,
  recordDisplayFallbackSql,
  recordDisplayNameSql,
  recordRoleLabelSql,
  sortTypeBuckets,
  systemRecordKeySql,
} from './file-buckets';
import { FileRelatedEntityType } from './file-related-entity.enum';

const MAX_TAGS = 50;
const MAX_TAG_LEN = 80;

function addOneYearIsoDate(baseIsoDate: string): string {
  const base = new Date(`${baseIsoDate}T00:00:00.000Z`);
  base.setUTCFullYear(base.getUTCFullYear() + 1);
  return base.toISOString().slice(0, 10);
}

export function normalizeFileUploadIsoDate(
  value?: string | null,
): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Invalid date format');
  }
  return parsed.toISOString().slice(0, 10);
}

export function resolveFileUploadDates(params: {
  effectiveDate?: string | null;
  expirationDate?: string | null;
  expiresAt?: string | null;
  todayIso?: string;
}): { effectiveDate: string; expirationDate: string } {
  const todayIso = params.todayIso ?? new Date().toISOString().slice(0, 10);
  const normalizedEffectiveDate =
    normalizeFileUploadIsoDate(params.effectiveDate ?? null) ?? todayIso;
  const normalizedExpiresAt = normalizeFileUploadIsoDate(
    params.expirationDate ?? params.expiresAt ?? null,
  );
  const resolvedExpirationDate =
    normalizedExpiresAt ?? addOneYearIsoDate(normalizedEffectiveDate);
  if (resolvedExpirationDate < todayIso) {
    throw new BadRequestException('expirationDate cannot be in the past');
  }
  if (resolvedExpirationDate < normalizedEffectiveDate) {
    throw new BadRequestException(
      'expirationDate must be on or after effectiveDate',
    );
  }
  return {
    effectiveDate: normalizedEffectiveDate,
    expirationDate: resolvedExpirationDate,
  };
}

export function parseTagsInput(raw?: string | null): string[] {
  if (!raw?.trim()) return [];
  const parts = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const trimmed = parts.map((t) => t.slice(0, MAX_TAG_LEN));
  return [...new Set(trimmed)].slice(0, MAX_TAGS);
}

export type FileListRow = {
  id: string;
  originalFilename: string;
  byteSize: number;
  mimeType: string | null;
  documentType: string | null;
  clientFileTypeId: string | null;
  effectiveDate: string | null;
  expirationDate: string | null;
  expiresAt: string | null;
  versionLabel: string | null;
  tags: string[];
  uploadedByUserId: string | null;
  uploadedByName: string | null;
  relatedEntityType: FileRelatedEntityType;
  relatedEntityId: string;
  relatedDisplayName: string;
  relatedRoleLabel: string;
  createdAt: Date;
  updatedAt: Date;
};

export type FileVersionRow = {
  id: string;
  versionNumber: number;
  versionLabel: string | null;
  originalFilename: string;
  byteSize: number;
  mimeType: string | null;
  uploadedByUserId: string | null;
  uploadedByName: string | null;
  createdAt: Date;
  isCurrent: boolean;
};

/** Ticket-shaped record returned by POST /api/files/upload. */
export type UploadedFileRecordDto = {
  id: string;
  filename: string;
  storageKey: string;
  mimeType: string | null;
  size: number;
  uploadedBy: string | null;
  associatedEntityType: FileRelatedEntityType;
  associatedEntityId: string;
  createdAt: Date;
};

export function toUploadedFileRecord(row: FileRecord): UploadedFileRecordDto {
  return {
    id: row.id,
    filename: row.originalFilename,
    storageKey: row.storagePath,
    mimeType: row.mimeType,
    size: row.byteSize,
    uploadedBy: row.uploadedByUserId,
    associatedEntityType: row.relatedEntityType,
    associatedEntityId: row.relatedEntityId,
    createdAt: row.createdAt,
  };
}

export type FileSignedDownloadDto = {
  id: string;
  originalFilename: string;
  mimeType: string | null;
  byteSize: number;
  signedUrl: string;
  expiresAt: Date;
  contentDisposition: 'inline' | 'attachment';
  uploadedByUserId: string | null;
  relatedEntityType: FileRelatedEntityType;
  relatedEntityId: string;
  documentType: string | null;
  versionLabel: string | null;
  tags: string[];
  createdAt: Date;
};

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (typeof chunk === 'string') {
      chunks.push(Buffer.from(chunk));
    } else {
      chunks.push(Buffer.from(chunk as Uint8Array));
    }
  }
  return Buffer.concat(chunks);
}

@Injectable()
export class FilesService {
  constructor(
    @InjectRepository(FileRecord)
    private readonly fileRepo: Repository<FileRecord>,
    @InjectRepository(CareCoordinator)
    private readonly ccRepo: Repository<CareCoordinator>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepo: Repository<OrgUser>,
    @InjectRepository(Organization)
    private readonly orgRepo: Repository<Organization>,
    @InjectRepository(ClientFileType)
    private readonly clientFileTypeRepo: Repository<ClientFileType>,
    @InjectRepository(CareCoordinatorPatient)
    private readonly careCoordinatorPatientRepo: Repository<CareCoordinatorPatient>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(TrainingContent)
    private readonly trainingContentRepo: Repository<TrainingContent>,
    private readonly storage: StorageService,
  ) {}

  private isOwnershipScoped(user: AuthTokenPayload): boolean {
    return user.role === Roles.CARE_COORDINATOR || user.role === Roles.DSP;
  }

  /**
   * Admin / SuperAdmin (and custom admin-surface roles): any file in org.
   * Coordinator / DSP: uploader, self row, assigned clients, owned shifts.
   */
  async assertCanAccessFile(
    user: AuthTokenPayload,
    record: FileRecord,
  ): Promise<void> {
    if (!user.org_id || record.orgId !== user.org_id) {
      throw new NotFoundException('File not found');
    }
    if (!this.isOwnershipScoped(user)) {
      return;
    }
    if (!user.id) {
      throw new ForbiddenException('You do not have access to this file');
    }
    if (record.uploadedByUserId === user.id) {
      return;
    }
    if (
      await this.userOwnsRelatedEntity(
        user,
        record.relatedEntityType,
        record.relatedEntityId,
        record.orgId,
      )
    ) {
      return;
    }
    throw new ForbiddenException('You do not have access to this file');
  }

  /**
   * Entity must exist in the org. Coordinator/DSP may only attach to records
   * they own (assigned client, self DSP/coordinator, owned shift).
   */
  async assertCanAttachRelatedEntity(
    user: AuthTokenPayload,
    type: FileRelatedEntityType,
    relatedEntityId: string,
  ): Promise<void> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    await this.assertRelatedEntityInOrg(orgId, type, relatedEntityId);
    if (!this.isOwnershipScoped(user)) {
      return;
    }
    if (
      user.id &&
      (await this.userOwnsRelatedEntity(user, type, relatedEntityId, orgId))
    ) {
      return;
    }
    throw new ForbiddenException('You cannot attach files to this record');
  }

  async findOneAccessibleForUser(
    id: string,
    user: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const record = await this.findOneForOrg(id, orgId);
    await this.assertCanAccessFile(user, record);
    return record;
  }

  private async userOwnsRelatedEntity(
    user: AuthTokenPayload,
    type: FileRelatedEntityType,
    relatedEntityId: string,
    orgId: string,
  ): Promise<boolean> {
    if (!user.id) return false;

    if (user.role === Roles.CARE_COORDINATOR) {
      if (type === FileRelatedEntityType.CARE_COORDINATOR) {
        const ccIds = await this.loadCoordinatorIds(user);
        return ccIds.includes(relatedEntityId);
      }
      if (type === FileRelatedEntityType.PATIENT) {
        return this.isAssignedCoordinatorClient(user, relatedEntityId);
      }
      if (type === FileRelatedEntityType.SHIFT) {
        const visit = await this.findVisitInOrg(relatedEntityId, orgId);
        if (!visit) return false;
        return this.isAssignedCoordinatorClient(user, visit.clientId);
      }
      return false;
    }

    if (user.role === Roles.DSP) {
      if (
        type === FileRelatedEntityType.DSP ||
        type === FileRelatedEntityType.USER
      ) {
        return relatedEntityId === user.id;
      }
      if (type === FileRelatedEntityType.PATIENT) {
        return this.isAssignedDspClient(user, relatedEntityId);
      }
      if (type === FileRelatedEntityType.SHIFT) {
        const visit = await this.findVisitInOrg(relatedEntityId, orgId);
        return Boolean(visit && visit.dspId === user.id);
      }
      return false;
    }

    return false;
  }

  private async loadCoordinatorIds(user: AuthTokenPayload): Promise<string[]> {
    if (!user.id || !user.org_id) return [];
    const rows = await this.ccRepo.find({
      where: { userId: user.id, orgId: user.org_id },
      select: ['id'],
    });
    return rows.map((row) => row.id);
  }

  private async isAssignedCoordinatorClient(
    user: AuthTokenPayload,
    patientId: string,
  ): Promise<boolean> {
    const ccIds = await this.loadCoordinatorIds(user);
    if (!ccIds.length) return false;
    const assignment = await this.careCoordinatorPatientRepo.findOne({
      where: {
        careCoordinatorId: In(ccIds),
        patientId,
        deletedAt: IsNull(),
      },
      select: ['id'],
    });
    return Boolean(assignment);
  }

  private async isAssignedDspClient(
    user: AuthTokenPayload,
    patientId: string,
  ): Promise<boolean> {
    if (!user.id) return false;
    const assignment = await this.caregiverPatientRepo.findOne({
      where: {
        clientId: patientId,
        userId: user.id,
        deletedAt: IsNull(),
      },
      select: ['id'],
    });
    return Boolean(assignment);
  }

  private async findVisitInOrg(
    visitId: string,
    orgId: string,
  ): Promise<Pick<Visit, 'id' | 'clientId' | 'dspId'> | null> {
    return this.visitRepo.findOne({
      where: { id: visitId, orgId, deletedAt: IsNull() },
      select: ['id', 'clientId', 'dspId'],
    });
  }

  private async loadCoordinatorPatientIds(ccIds: string[]): Promise<string[]> {
    if (!ccIds.length) return [];
    const links = await this.careCoordinatorPatientRepo.find({
      where: { careCoordinatorId: In(ccIds), deletedAt: IsNull() },
      select: ['patientId'],
    });
    return [...new Set(links.map((link) => link.patientId))];
  }

  private async loadDspPatientIds(userId: string): Promise<string[]> {
    const links = await this.caregiverPatientRepo.find({
      where: { userId, deletedAt: IsNull() },
      select: ['clientId'],
    });
    return [...new Set(links.map((link) => link.clientId))];
  }

  private async applyOwnershipScope(
    qb: SelectQueryBuilder<FileRecord>,
    user: AuthTokenPayload,
  ): Promise<void> {
    if (!this.isOwnershipScoped(user)) return;
    if (!user.id) {
      throw new ForbiddenException('You do not have access to this file');
    }

    const scopeUserId = user.id;

    if (user.role === Roles.CARE_COORDINATOR) {
      const ccIds = await this.loadCoordinatorIds(user);
      const patientIds = await this.loadCoordinatorPatientIds(ccIds);
      qb.andWhere(
        new Brackets((sub) => {
          sub.where('f.uploaded_by_user_id = :scopeUserId', { scopeUserId });
          if (ccIds.length) {
            sub.orWhere(
              '(f.related_entity_type = :scopeCcType AND f.related_entity_id IN (:...scopeCcIds))',
              {
                scopeCcType: FileRelatedEntityType.CARE_COORDINATOR,
                scopeCcIds: ccIds,
              },
            );
          }
          if (patientIds.length) {
            sub.orWhere(
              '(f.related_entity_type = :scopePatientType AND f.related_entity_id IN (:...scopePatientIds))',
              {
                scopePatientType: FileRelatedEntityType.PATIENT,
                scopePatientIds: patientIds,
              },
            );
            sub.orWhere(
              `(f.related_entity_type = :scopeShiftType AND EXISTS (
                SELECT 1 FROM visits v
                WHERE v.id = f.related_entity_id
                  AND v.org_id = :scopeOrgId
                  AND v.deleted_at IS NULL
                  AND v.patient_id IN (:...scopePatientIds)
              ))`,
              {
                scopeShiftType: FileRelatedEntityType.SHIFT,
                scopeOrgId: user.org_id,
                scopePatientIds: patientIds,
              },
            );
          }
        }),
      );
      return;
    }

    const patientIds = await this.loadDspPatientIds(scopeUserId);
    qb.andWhere(
      new Brackets((sub) => {
        sub.where('f.uploaded_by_user_id = :scopeUserId', { scopeUserId });
        sub.orWhere(
          '(f.related_entity_type IN (:...scopeSelfTypes) AND f.related_entity_id = :scopeUserId)',
          {
            scopeSelfTypes: [
              FileRelatedEntityType.DSP,
              FileRelatedEntityType.USER,
            ],
          },
        );
        if (patientIds.length) {
          sub.orWhere(
            '(f.related_entity_type = :scopePatientType AND f.related_entity_id IN (:...scopePatientIds))',
            {
              scopePatientType: FileRelatedEntityType.PATIENT,
              scopePatientIds: patientIds,
            },
          );
        }
        sub.orWhere(
          `(f.related_entity_type = :scopeShiftType AND EXISTS (
            SELECT 1 FROM visits v
            WHERE v.id = f.related_entity_id
              AND v.org_id = :scopeOrgId
              AND v.deleted_at IS NULL
              AND v.caregiver_id = :scopeUserId
          ))`,
          {
            scopeShiftType: FileRelatedEntityType.SHIFT,
            scopeOrgId: user.org_id,
          },
        );
      }),
    );
  }

  async readBufferForOrg(
    id: string,
    orgId: string,
  ): Promise<{ record: FileRecord; buffer: Buffer }> {
    const record = await this.findOneForOrg(id, orgId);
    const stream = await this.storage.getObjectStream(record.storagePath);
    return { record, buffer: await readStreamToBuffer(stream) };
  }

  async getSignedDownloadForOrg(
    id: string,
    user: AuthTokenPayload,
  ): Promise<FileSignedDownloadDto> {
    const record = await this.findOneAccessibleForUser(id, user);
    const expiresIn = this.storage.signedUrlExpiresIn;
    const signedUrl = await this.storage.getSignedDownloadUrl({
      key: record.storagePath,
      filename: record.originalFilename,
      mimeType: record.mimeType ?? undefined,
      expiresIn,
      contentDisposition: 'inline',
    });
    return {
      id: record.id,
      originalFilename: record.originalFilename,
      mimeType: record.mimeType,
      byteSize: record.byteSize,
      signedUrl,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
      contentDisposition: 'inline',
      uploadedByUserId: record.uploadedByUserId,
      relatedEntityType: record.relatedEntityType,
      relatedEntityId: record.relatedEntityId,
      documentType: record.documentType,
      versionLabel: record.versionLabel,
      tags: record.tags ?? [],
      createdAt: record.createdAt,
    };
  }

  async streamFileToResponse(
    record: FileRecord,
    res: Response,
    disposition: 'inline' | 'attachment' = 'inline',
  ): Promise<void> {
    const stream = await this.storage.getObjectStream(record.storagePath);
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${encodeURIComponent(record.originalFilename)}"`,
    );
    if (record.mimeType) {
      res.setHeader('Content-Type', record.mimeType);
    }
    await pipeline(stream, res);
  }

  private multerTempAbsolutePath(file: Express.Multer.File): string | null {
    if (file.path) return file.path;
    if (file.destination && file.filename) {
      return path.join(file.destination, file.filename);
    }
    return null;
  }

  private async readMulterBody(file: Express.Multer.File): Promise<Buffer> {
    if (file.buffer != null) {
      return file.buffer;
    }
    const absolute = this.multerTempAbsolutePath(file);
    if (!absolute) {
      throw new BadRequestException(
        `Could not read file: ${file.originalname}`,
      );
    }
    try {
      return await fs.readFile(absolute);
    } catch {
      throw new BadRequestException(
        `Could not read file: ${file.originalname}`,
      );
    }
  }

  private async discardMulterTemp(file: Express.Multer.File): Promise<void> {
    const absolute = this.multerTempAbsolutePath(file);
    if (!absolute) return;
    await fs.unlink(absolute).catch(() => undefined);
  }

  private async discardMulterTemps(
    files: Express.Multer.File[],
  ): Promise<void> {
    await Promise.all(files.map((file) => this.discardMulterTemp(file)));
  }

  private async resolveClientFileTypeForUpload(params: {
    orgId: string;
    relatedEntityType: FileRelatedEntityType;
    clientFileTypeId?: string | null;
  }): Promise<ClientFileType | null> {
    const { orgId, relatedEntityType, clientFileTypeId } = params;
    if (!clientFileTypeId) return null;

    if (relatedEntityType !== FileRelatedEntityType.PATIENT) {
      throw new BadRequestException(
        'clientFileTypeId can only be used for client files',
      );
    }

    const row = await this.clientFileTypeRepo.findOne({
      where: {
        id: clientFileTypeId,
        orgId,
        isActive: true,
        deletedAt: IsNull(),
      },
    });
    if (!row) {
      throw new NotFoundException('Client file type not found');
    }
    return row;
  }

  async assertRelatedEntityInOrg(
    orgId: string,
    type: FileRelatedEntityType,
    relatedEntityId: string,
  ): Promise<void> {
    switch (type) {
      case FileRelatedEntityType.CARE_COORDINATOR: {
        const c = await this.ccRepo.findOne({
          where: { id: relatedEntityId, orgId },
        });
        if (!c) throw new NotFoundException('Care coordinator not found');
        return;
      }
      case FileRelatedEntityType.PATIENT: {
        const p = await this.patientRepo.findOne({
          where: { id: relatedEntityId, orgId },
        });
        if (!p) throw new NotFoundException('Client not found');
        return;
      }
      case FileRelatedEntityType.DSP: {
        const ou = await this.orgUserRepo.findOne({
          where: { userId: relatedEntityId, orgId },
        });
        if (!ou) throw new NotFoundException('DSP not found in organization');
        return;
      }
      case FileRelatedEntityType.USER: {
        const ou = await this.orgUserRepo.findOne({
          where: { userId: relatedEntityId, orgId },
        });
        if (!ou) throw new NotFoundException('User not found in organization');
        return;
      }
      case FileRelatedEntityType.SYSTEM: {
        if (relatedEntityId !== orgId) {
          throw new BadRequestException('Invalid system file binding');
        }
        const org = await this.orgRepo.findOne({ where: { id: orgId } });
        if (!org) throw new NotFoundException('Organization not found');
        return;
      }
      case FileRelatedEntityType.SHIFT: {
        const visit = await this.visitRepo.findOne({
          where: { id: relatedEntityId, orgId, deletedAt: IsNull() },
        });
        if (!visit) throw new NotFoundException('Shift not found');
        return;
      }
      case FileRelatedEntityType.TRAINING_CONTENT: {
        const content = await this.trainingContentRepo.findOne({
          where: { id: relatedEntityId, orgId },
        });
        if (!content) {
          throw new NotFoundException('Training content not found');
        }
        return;
      }
      default:
        throw new BadRequestException('Invalid related entity type');
    }
  }

  /**
   * Validate magic bytes, put the object in storage, then insert the files row.
   * On DB failure the stored object is deleted so blobs are not orphaned.
   */
  async saveUploadedFilesFromMulter(params: {
    orgId: string;
    uploadedByUserId: string | null;
    relatedEntityType: FileRelatedEntityType;
    relatedEntityId: string;
    files: Express.Multer.File[];
    profile:
      | 'documentsAndImages'
      | 'shiftPhotos'
      | 'trainingAssets'
      | 'trainingVideo'
      | 'trainingCaption';
    documentType?: string | null;
    clientFileTypeId?: string | null;
    effectiveDate?: string | null;
    expirationDate?: string | null;
    expiresAt?: string | null;
    tags?: string[] | null;
  }): Promise<{ saved: FileRecord[] }> {
    const {
      orgId,
      uploadedByUserId,
      relatedEntityType,
      relatedEntityId,
      files,
      profile,
      documentType,
      clientFileTypeId,
      effectiveDate,
      expirationDate,
      expiresAt,
      tags,
    } = params;

    if (!files?.length) {
      return { saved: [] };
    }

    const payloads: Array<{ file: Express.Multer.File; body: Buffer }> = [];
    try {
      for (const file of files) {
        const body = await this.readMulterBody(file);
        if (!validateBufferMagicBytes(body, profile)) {
          throw new BadRequestException(
            `File type not allowed (magic bytes): ${file.originalname}`,
          );
        }
        payloads.push({ file, body });
      }
    } catch (error) {
      await this.discardMulterTemps(files);
      throw error;
    }

    await this.discardMulterTemps(files);

    const clientFileType = await this.resolveClientFileTypeForUpload({
      orgId,
      relatedEntityType,
      clientFileTypeId,
    });
    const docType = clientFileType?.name ?? documentType?.trim() ?? null;
    const resolvedDates = resolveFileUploadDates({
      effectiveDate,
      expirationDate,
      expiresAt,
    });
    const tagList = tags?.length ? tags : [];
    const saved: FileRecord[] = [];

    for (const { file, body } of payloads) {
      const storagePath = buildStorageKey({
        entityType: relatedEntityType,
        orgId,
        entityId: relatedEntityId,
        originalFilename: file.originalname,
      });
      await this.storage.putObject({
        key: storagePath,
        body,
        contentType: file.mimetype || undefined,
        contentLength: body.length,
      });
      try {
        const documentId = randomUUID();
        const row = this.fileRepo.create({
          orgId,
          storagePath,
          originalFilename: file.originalname,
          byteSize: body.length,
          mimeType: file.mimetype || null,
          documentType: docType,
          clientFileTypeId: clientFileType?.id ?? null,
          effectiveDate: resolvedDates.effectiveDate,
          expiresAt: resolvedDates.expirationDate,
          versionLabel: 'v1',
          versionNumber: 1,
          documentId,
          isCurrent: true,
          tags: tagList,
          uploadedByUserId,
          relatedEntityType,
          relatedEntityId,
        });
        saved.push(await this.fileRepo.save(row));
      } catch (error) {
        await this.storage.deleteObject(storagePath).catch(() => undefined);
        throw error;
      }
    }

    return { saved };
  }

  /**
   * Insert a files row for an object that is already in storage.
   * Caller deletes the object if this throws.
   */
  async createRecordForExistingObject(params: {
    orgId: string;
    uploadedByUserId: string | null;
    relatedEntityType: FileRelatedEntityType;
    relatedEntityId: string;
    storagePath: string;
    originalFilename: string;
    byteSize: number;
    mimeType: string | null;
    documentType?: string | null;
    clientFileTypeId?: string | null;
    effectiveDate?: string | null;
    expirationDate?: string | null;
    expiresAt?: string | null;
    tags?: string[] | null;
  }): Promise<FileRecord> {
    const clientFileType = await this.resolveClientFileTypeForUpload({
      orgId: params.orgId,
      relatedEntityType: params.relatedEntityType,
      clientFileTypeId: params.clientFileTypeId,
    });
    const resolvedDates = resolveFileUploadDates({
      effectiveDate: params.effectiveDate,
      expirationDate: params.expirationDate,
      expiresAt: params.expiresAt,
    });
    const row = this.fileRepo.create({
      orgId: params.orgId,
      storagePath: params.storagePath,
      originalFilename: params.originalFilename,
      byteSize: params.byteSize,
      mimeType: params.mimeType,
      documentType: clientFileType?.name ?? params.documentType?.trim() ?? null,
      clientFileTypeId: clientFileType?.id ?? null,
      effectiveDate: resolvedDates.effectiveDate,
      expiresAt: resolvedDates.expirationDate,
      versionLabel: 'v1',
      versionNumber: 1,
      documentId: randomUUID(),
      isCurrent: true,
      tags: params.tags?.length ? params.tags : [],
      uploadedByUserId: params.uploadedByUserId,
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
    });
    return this.fileRepo.save(row);
  }

  async createNewVersionFromMulter(params: {
    orgId: string;
    uploadedByUserId: string | null;
    parentFileId: string;
    file: Express.Multer.File;
    profile:
      | 'documentsAndImages'
      | 'shiftPhotos'
      | 'trainingAssets'
      | 'trainingVideo'
      | 'trainingCaption';
    user?: AuthTokenPayload;
  }): Promise<FileRecord> {
    const head = await this.fileRepo.findOne({
      where: {
        id: params.parentFileId,
        orgId: params.orgId,
        deletedAt: IsNull(),
      },
    });
    if (!head) {
      throw new NotFoundException('File not found');
    }
    if (params.user) {
      await this.assertCanAccessFile(params.user, head);
    }

    let body: Buffer;
    try {
      body = await this.readMulterBody(params.file);
    } catch (error) {
      await this.discardMulterTemp(params.file);
      throw error;
    }
    if (!validateBufferMagicBytes(body, params.profile)) {
      await this.discardMulterTemp(params.file);
      throw new BadRequestException(
        `File type not allowed (magic bytes): ${params.file.originalname}`,
      );
    }
    await this.discardMulterTemp(params.file);

    const documentId = head.documentId;
    const maxRow = await this.fileRepo
      .createQueryBuilder('f')
      .select('MAX(f.version_number)', 'max')
      .where('f.document_id = :documentId', { documentId })
      .andWhere('f.org_id = :orgId', { orgId: params.orgId })
      .getRawOne<{ max: string | null }>();
    const nextVersion =
      (maxRow?.max ? parseInt(String(maxRow.max), 10) : 0) + 1;
    const storagePath = buildStorageKey({
      entityType: head.relatedEntityType,
      orgId: params.orgId,
      entityId: head.relatedEntityId,
      originalFilename: params.file.originalname,
    });

    await this.storage.putObject({
      key: storagePath,
      body,
      contentType: params.file.mimetype || undefined,
      contentLength: body.length,
    });

    try {
      return await this.fileRepo.manager.transaction(async (em) => {
        await em
          .createQueryBuilder()
          .update(FileRecord)
          .set({ isCurrent: false })
          .where('document_id = :documentId', { documentId })
          .andWhere('org_id = :orgId', { orgId: params.orgId })
          .andWhere('deleted_at IS NULL')
          .execute();

        const row = em.create(FileRecord, {
          orgId: params.orgId,
          storagePath,
          originalFilename: params.file.originalname,
          byteSize: body.length,
          mimeType: params.file.mimetype || null,
          documentType: head.documentType,
          clientFileTypeId: head.clientFileTypeId,
          effectiveDate: head.effectiveDate,
          expiresAt: head.expiresAt,
          tags: head.tags ?? [],
          versionLabel: `v${nextVersion}`,
          versionNumber: nextVersion,
          documentId,
          isCurrent: true,
          uploadedByUserId: params.uploadedByUserId,
          relatedEntityType: head.relatedEntityType,
          relatedEntityId: head.relatedEntityId,
        });
        return em.save(row);
      });
    } catch (error) {
      await this.storage.deleteObject(storagePath).catch(() => undefined);
      throw error;
    }
  }

  async listVersionsForOrg(
    fileId: string,
    user: AuthTokenPayload,
  ): Promise<FileVersionRow[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const anchor = await this.findOneAccessibleForUser(fileId, user);

    const versions = await this.fileRepo.find({
      where: {
        documentId: anchor.documentId,
        orgId,
        deletedAt: IsNull(),
      },
      order: { versionNumber: 'DESC' },
    });

    const uploaderIds = [
      ...new Set(versions.map((v) => v.uploadedByUserId).filter(Boolean)),
    ] as string[];
    const uploaders =
      uploaderIds.length > 0
        ? await this.userRepo.find({
            where: { id: In(uploaderIds) },
            select: ['id', 'firstName', 'lastName'],
          })
        : [];
    const upMap = new Map<string, User>();
    for (const u of uploaders) {
      upMap.set(u.id, u);
    }

    return versions.map((v) => {
      const up = v.uploadedByUserId ? upMap.get(v.uploadedByUserId) : undefined;
      const uploadedByName = up
        ? [up.firstName, up.lastName].filter(Boolean).join(' ') || null
        : null;
      return {
        id: v.id,
        versionNumber: v.versionNumber,
        versionLabel: v.versionLabel,
        originalFilename: v.originalFilename,
        byteSize: v.byteSize,
        mimeType: v.mimeType,
        uploadedByUserId: v.uploadedByUserId,
        uploadedByName,
        createdAt: v.createdAt,
        isCurrent: v.isCurrent,
      };
    });
  }

  async patchTagsForOrg(
    fileId: string,
    user: AuthTokenPayload,
    tags: string[],
  ): Promise<void> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const row = await this.fileRepo.findOne({
      where: {
        id: fileId,
        orgId,
        deletedAt: IsNull(),
        isCurrent: true,
      },
    });
    if (!row) {
      throw new NotFoundException('File not found');
    }
    await this.assertCanAccessFile(user, row);
    const res = await this.fileRepo
      .createQueryBuilder()
      .update(FileRecord)
      .set({ tags })
      .where('document_id = :documentId', { documentId: row.documentId })
      .andWhere('org_id = :orgId', { orgId })
      .andWhere('deleted_at IS NULL')
      .execute();
    if (!res.affected) {
      throw new NotFoundException('File not found');
    }
  }

  async findOneForOrg(id: string, orgId: string): Promise<FileRecord> {
    const row = await this.fileRepo.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!row) {
      throw new NotFoundException('File not found');
    }
    return row;
  }

  /**
   * Delete every version's blob from storage, then soft-delete the DB rows
   * so audit metadata (`deleted_at`, `deleted_by`) remains.
   */
  async softRemoveForOrg(id: string, user: AuthTokenPayload): Promise<void> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    const row = await this.fileRepo.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!row) {
      throw new NotFoundException('File not found');
    }
    await this.assertCanAccessFile(user, row);

    const versions = await this.fileRepo.find({
      where: {
        documentId: row.documentId,
        orgId,
        deletedAt: IsNull(),
      },
      select: ['id', 'storagePath'],
    });
    if (!versions.length) {
      throw new NotFoundException('File not found');
    }

    const keys = [
      ...new Set(
        versions.map((version) => version.storagePath).filter(Boolean),
      ),
    ];
    await Promise.all(keys.map((key) => this.storage.deleteObject(key)));

    const res = await this.fileRepo
      .createQueryBuilder()
      .update(FileRecord)
      .set({
        deletedBy: user.id ?? null,
        deletedAt: new Date(),
      })
      .where('document_id = :docId', { docId: row.documentId })
      .andWhere('org_id = :orgId', { orgId })
      .andWhere('deleted_at IS NULL')
      .execute();

    if (!res.affected) {
      throw new NotFoundException('File not found');
    }
  }

  private filesInOrgQb(orgId: string): SelectQueryBuilder<FileRecord> {
    return this.fileRepo
      .createQueryBuilder('f')
      .where('f.org_id = :orgId', { orgId })
      .andWhere('f.deleted_at IS NULL')
      .andWhere('f.is_current = :isCur', { isCur: true });
  }

  /** Shared list filters. Text search is filename-only and optional for bucket queries. */
  private applyListFilters(
    qb: SelectQueryBuilder<FileRecord>,
    query: ListFilesQueryDto,
    options?: { includeSearch?: boolean },
  ): void {
    if (options?.includeSearch !== false && query.search?.trim()) {
      qb.andWhere('f.original_filename ILIKE :search', {
        search: `%${query.search.trim()}%`,
      });
    }

    if (query.documentType?.trim()) {
      const docType = query.documentType.trim();
      if (docType.toLowerCase() === 'other') {
        qb.andWhere(
          "(f.document_type IS NULL OR TRIM(COALESCE(f.document_type, '')) = '' OR LOWER(TRIM(f.document_type)) = :otherDocFilter)",
          { otherDocFilter: 'other' },
        );
      } else {
        qb.andWhere('f.document_type = :docType', {
          docType,
        });
      }
    }

    if (query.relatedPatientId?.trim()) {
      qb.andWhere(
        'f.related_entity_type = :pt AND f.related_entity_id = :pid',
        {
          pt: FileRelatedEntityType.PATIENT,
          pid: query.relatedPatientId.trim(),
        },
      );
    }

    if (query.relatedDspId?.trim()) {
      qb.andWhere(
        'f.related_entity_type = :dt AND f.related_entity_id = :did',
        {
          dt: FileRelatedEntityType.DSP,
          did: query.relatedDspId.trim(),
        },
      );
    }

    if (query.relatedCareCoordinatorId?.trim()) {
      qb.andWhere(
        'f.related_entity_type = :ct AND f.related_entity_id = :cid',
        {
          ct: FileRelatedEntityType.CARE_COORDINATOR,
          cid: query.relatedCareCoordinatorId.trim(),
        },
      );
    }

    if (query.uploadedByUserId?.trim()) {
      qb.andWhere('f.uploaded_by_user_id = :uid', {
        uid: query.uploadedByUserId.trim(),
      });
    }

    if (query.uploadDateFrom?.trim()) {
      qb.andWhere('f.created_at >= :from', { from: query.uploadDateFrom });
    }

    if (query.uploadDateTo?.trim()) {
      qb.andWhere('f.created_at <= :to', { to: query.uploadDateTo });
    }

    const relatedType = parseFileRelatedEntityType(query.relatedEntityType);
    if (relatedType) {
      qb.andWhere('f.related_entity_type = :relatedEntityType', {
        relatedEntityType: relatedType,
      });
    }

    if (query.relatedEntityId?.trim()) {
      qb.andWhere('f.related_entity_id = :relatedEntityId', {
        relatedEntityId: query.relatedEntityId.trim(),
      });
    }

    if (
      query.systemRecordName !== undefined &&
      query.systemRecordName !== null
    ) {
      qb.andWhere('f.related_entity_type = :systemFilterType', {
        systemFilterType: FileRelatedEntityType.SYSTEM,
      });
      qb.andWhere(
        `COALESCE(NULLIF(BTRIM(f.tags[1]), ''), '') = :systemRecordName`,
        { systemRecordName: query.systemRecordName.trim() },
      );
    }
  }

  /** Name joins used by record-bucket aggregation. Alias on files is `f`. */
  private applyRecordBucketJoins(qb: SelectQueryBuilder<FileRecord>): void {
    const patient = FileRelatedEntityType.PATIENT;
    const dsp = FileRelatedEntityType.DSP;
    const user = FileRelatedEntityType.USER;
    const cc = FileRelatedEntityType.CARE_COORDINATOR;
    const shift = FileRelatedEntityType.SHIFT;
    const training = FileRelatedEntityType.TRAINING_CONTENT;
    qb.leftJoin(
      'patients',
      'p',
      `f.related_entity_type = '${patient}' AND p.id = f.related_entity_id AND p.org_id = f.org_id`,
    );
    qb.leftJoin(
      'users',
      'du',
      `f.related_entity_type = '${dsp}' AND du.id = f.related_entity_id`,
    );
    qb.leftJoin(
      'users',
      'uu',
      `f.related_entity_type = '${user}' AND uu.id = f.related_entity_id`,
    );
    qb.leftJoin(
      'care_coordinators',
      'cc',
      `f.related_entity_type = '${cc}' AND cc.id = f.related_entity_id AND cc.org_id = f.org_id`,
    );
    qb.leftJoin(
      'visits',
      'v',
      `f.related_entity_type = '${shift}' AND v.id = f.related_entity_id AND v.org_id = f.org_id AND v.deleted_at IS NULL`,
    );
    qb.leftJoin('patients', 'sp', 'v.patient_id = sp.id');
    qb.leftJoin(
      'training_contents',
      'tc',
      `f.related_entity_type = '${training}' AND tc.id = f.related_entity_id AND tc.org_id = f.org_id`,
    );
  }

  async listTypeBuckets(
    user: AuthTokenPayload,
    query: ListFilesQueryDto,
  ): Promise<FileTypeBucket[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const qb = this.filesInOrgQb(orgId);
    await this.applyOwnershipScope(qb, user);
    this.applyListFilters(qb, query, { includeSearch: false });

    const systemKey = systemRecordKeySql('f');
    qb.select('f.related_entity_type', 'relatedEntityType')
      .addSelect('COUNT(*)', 'fileCount')
      .addSelect(
        `COUNT(DISTINCT (CAST(f.related_entity_id AS text) || '|' || (${systemKey})))`,
        'recordCount',
      )
      .groupBy('f.related_entity_type');

    const raw = await qb.getRawMany<Record<string, unknown>>();
    return sortTypeBuckets(
      raw.map((row) => ({
        relatedEntityType: rawString(row, 'relatedEntityType'),
        fileCount: Number(rawField(row, 'fileCount') ?? 0),
        recordCount: Number(rawField(row, 'recordCount') ?? 0),
      })),
    );
  }

  async listRecordBuckets(
    user: AuthTokenPayload,
    query: ListFilesQueryDto,
  ): Promise<CommonPaginationResponse<FileRecordBucket>> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const page = Math.max(Number(query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 24, 1), 100);
    const skip = (page - 1) * limit;
    const term = query.search?.trim() ?? '';

    const qb = this.filesInOrgQb(orgId);
    await this.applyOwnershipScope(qb, user);
    this.applyListFilters(qb, query, { includeSearch: false });
    this.applyRecordBucketJoins(qb);

    const shown = `COALESCE(${recordDisplayNameSql()}, ${recordDisplayFallbackSql()})`;
    const systemKey = systemRecordKeySql('f');
    qb.select('f.related_entity_type', 'relatedEntityType')
      .addSelect('f.related_entity_id', 'relatedEntityId')
      .addSelect(systemKey, 'systemRecordName')
      .addSelect(`MAX(${shown})`, 'displayName')
      .addSelect(`MAX(${recordRoleLabelSql()})`, 'roleLabel')
      .addSelect('COUNT(*)', 'fileCount')
      .addSelect('MAX(f.updated_at)', 'lastUpdatedAt')
      .groupBy('f.related_entity_type')
      .addGroupBy('f.related_entity_id')
      .addGroupBy(systemKey);

    if (term) {
      qb.addSelect(`(MAX(${shown}) ILIKE :bucketSearch)`, 'nameHit');
      qb.addSelect(
        'bool_or(f.original_filename ILIKE :bucketSearch)',
        'fileHit',
      );
      qb.setParameter('bucketSearch', `%${term}%`);
    }

    const raw = await qb.getRawMany<Record<string, unknown>>();
    const mapped = raw
      .map((row) => this.mapRecordBucket(row, Boolean(term)))
      .filter((row): row is FileRecordBucket => row !== null)
      .sort((a, b) =>
        a.displayName.localeCompare(b.displayName, undefined, {
          sensitivity: 'base',
        }),
      );

    const pageRows = mapped.slice(skip, skip + limit);
    return {
      data: pageRows,
      total: mapped.length,
      page,
      limit,
      hasMore: skip + pageRows.length < mapped.length,
    };
  }

  private mapRecordBucket(
    row: Record<string, unknown>,
    searched: boolean,
  ): FileRecordBucket | null {
    const relatedEntityType = rawString(row, 'relatedEntityType');
    const relatedEntityId = rawString(row, 'relatedEntityId');
    if (!relatedEntityType || !relatedEntityId) return null;

    const nameHit = rawBool(rawField(row, 'nameHit'));
    const fileHit = rawBool(rawField(row, 'fileHit'));
    if (searched && !nameHit && !fileHit) return null;

    let matchedBy: FileRecordBucketMatch = 'name';
    if (nameHit && fileHit) matchedBy = 'both';
    else if (fileHit) matchedBy = 'file';
    const systemKey = rawString(row, 'systemRecordName');
    const lastUpdatedAt = rawDate(rawField(row, 'lastUpdatedAt'));

    return {
      relatedEntityType,
      relatedEntityId,
      systemRecordName:
        relatedEntityType === String(FileRelatedEntityType.SYSTEM)
          ? systemKey
          : null,
      displayName: rawString(row, 'displayName') || '—',
      roleLabel: rawString(row, 'roleLabel') || '—',
      fileCount: Number(rawField(row, 'fileCount') ?? 0),
      lastUpdatedAt,
      matchedBy,
    };
  }

  async findAllForOrg(
    user: AuthTokenPayload,
    query: ListFilesQueryDto,
  ): Promise<CommonPaginationResponse<FileListRow>> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 10, 100);
    const skip = (page - 1) * limit;

    const qb = this.filesInOrgQb(orgId);
    await this.applyOwnershipScope(qb, user);
    this.applyListFilters(qb, query);

    qb.orderBy('f.updated_at', 'DESC');
    qb.skip(skip).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const data = await this.enrichRows(orgId, rows);

    return {
      data,
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }

  private async enrichRows(
    orgId: string,
    rows: FileRecord[],
  ): Promise<FileListRow[]> {
    const ccIds = rows
      .filter(
        (r) => r.relatedEntityType === FileRelatedEntityType.CARE_COORDINATOR,
      )
      .map((r) => r.relatedEntityId);
    const patientIds = rows
      .filter((r) => r.relatedEntityType === FileRelatedEntityType.PATIENT)
      .map((r) => r.relatedEntityId);
    const dspIds = rows
      .filter(
        (r) =>
          r.relatedEntityType === FileRelatedEntityType.DSP ||
          r.relatedEntityType === FileRelatedEntityType.USER,
      )
      .map((r) => r.relatedEntityId);
    const uploaderIds = [
      ...new Set(rows.map((r) => r.uploadedByUserId).filter(Boolean)),
    ] as string[];

    const [ccs, patients, dsps, uploaders] = await Promise.all([
      ccIds.length
        ? this.ccRepo.find({
            where: { id: In(ccIds), orgId },
            select: ['id', 'firstName', 'lastName'],
          })
        : [],
      patientIds.length
        ? this.patientRepo.find({
            where: { id: In(patientIds), orgId },
            select: ['id', 'firstName', 'lastName'],
          })
        : [],
      dspIds.length
        ? this.userRepo.find({
            where: { id: In(dspIds) },
            select: ['id', 'firstName', 'lastName'],
          })
        : [],
      uploaderIds.length
        ? this.userRepo.find({
            where: { id: In(uploaderIds) },
            select: ['id', 'firstName', 'lastName'],
          })
        : [],
    ]);

    const ccMap = new Map<string, CareCoordinator>();
    for (const c of ccs) {
      ccMap.set(c.id, c);
    }
    const patientMap = new Map<string, Patient>();
    for (const p of patients) {
      patientMap.set(p.id, p);
    }
    const dspMap = new Map<string, User>();
    for (const d of dsps) {
      dspMap.set(d.id, d);
    }
    const upMap = new Map<string, User>();
    for (const u of uploaders) {
      upMap.set(u.id, u);
    }

    return rows.map((r) => {
      const { relatedDisplayName, relatedRoleLabel } = this.resolveRelated(
        r,
        ccMap,
        patientMap,
        dspMap,
      );
      const up = r.uploadedByUserId ? upMap.get(r.uploadedByUserId) : undefined;
      const uploadedByName = up
        ? [up.firstName, up.lastName].filter(Boolean).join(' ') || null
        : null;

      return {
        id: r.id,
        originalFilename: r.originalFilename,
        byteSize: r.byteSize,
        mimeType: r.mimeType,
        documentType: r.documentType,
        clientFileTypeId: r.clientFileTypeId,
        effectiveDate: r.effectiveDate,
        expirationDate: r.expiresAt,
        expiresAt: r.expiresAt,
        versionLabel: r.versionLabel,
        tags: r.tags ?? [],
        uploadedByUserId: r.uploadedByUserId,
        uploadedByName,
        relatedEntityType: r.relatedEntityType,
        relatedEntityId: r.relatedEntityId,
        relatedDisplayName,
        relatedRoleLabel,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  private resolveRelated(
    r: FileRecord,
    ccMap: Map<string, CareCoordinator>,
    patientMap: Map<string, Patient>,
    dspMap: Map<string, User>,
  ): { relatedDisplayName: string; relatedRoleLabel: string } {
    switch (r.relatedEntityType) {
      case FileRelatedEntityType.CARE_COORDINATOR: {
        const cc = ccMap.get(r.relatedEntityId);
        const name = cc
          ? [cc.firstName, cc.lastName].filter(Boolean).join(' ')
          : '—';
        return {
          relatedDisplayName: name,
          relatedRoleLabel: 'Care Coordinator',
        };
      }
      case FileRelatedEntityType.PATIENT: {
        const p = patientMap.get(r.relatedEntityId);
        const name = p
          ? [p.firstName, p.lastName].filter(Boolean).join(' ')
          : '—';
        return { relatedDisplayName: name, relatedRoleLabel: 'Client' };
      }
      case FileRelatedEntityType.DSP: {
        const u = dspMap.get(r.relatedEntityId);
        const name = u
          ? [u.firstName, u.lastName].filter(Boolean).join(' ')
          : '—';
        return { relatedDisplayName: name, relatedRoleLabel: 'DSP' };
      }
      case FileRelatedEntityType.USER: {
        const u = dspMap.get(r.relatedEntityId);
        const name = u
          ? [u.firstName, u.lastName].filter(Boolean).join(' ')
          : '—';
        return { relatedDisplayName: name, relatedRoleLabel: 'User' };
      }
      case FileRelatedEntityType.SHIFT: {
        return { relatedDisplayName: 'Shift', relatedRoleLabel: 'Shift' };
      }
      case FileRelatedEntityType.SYSTEM: {
        const firstTag = (r.tags ?? []).find((t) => t?.trim());
        return {
          relatedDisplayName: firstTag?.trim() || 'Organization',
          relatedRoleLabel: 'System',
        };
      }
      case FileRelatedEntityType.TRAINING_CONTENT: {
        return {
          relatedDisplayName: 'Training Hub',
          relatedRoleLabel: 'Training',
        };
      }
      case FileRelatedEntityType.FORM_SUBMISSION: {
        return {
          relatedDisplayName: 'Form submission',
          relatedRoleLabel: 'Form',
        };
      }
      default:
        return { relatedDisplayName: '—', relatedRoleLabel: '—' };
    }
  }

  async saveShiftFormPdf(params: {
    orgId: string;
    uploadedByUserId: string;
    patientId: string;
    filename: string;
    buffer: Buffer;
  }): Promise<FileRecord> {
    const { orgId, uploadedByUserId, patientId, filename, buffer } = params;

    if (!validateBufferMagicBytes(buffer, 'documentsAndImages')) {
      throw new BadRequestException('Generated shift form is not a valid PDF.');
    }

    const storagePath = buildStorageKey({
      entityType: FileRelatedEntityType.PATIENT,
      orgId,
      entityId: patientId,
      originalFilename: filename,
    });

    await this.storage.putObject({
      key: storagePath,
      body: buffer,
      contentType: 'application/pdf',
      contentLength: buffer.length,
    });

    const resolvedDates = resolveFileUploadDates({});
    const documentId = randomUUID();

    try {
      const row = this.fileRepo.create({
        orgId,
        storagePath,
        originalFilename: filename,
        byteSize: buffer.length,
        mimeType: 'application/pdf',
        documentType: 'Shift Form',
        clientFileTypeId: null,
        effectiveDate: resolvedDates.effectiveDate,
        expiresAt: resolvedDates.expirationDate,
        versionLabel: 'v1',
        versionNumber: 1,
        documentId,
        isCurrent: true,
        tags: ['shift-form'],
        uploadedByUserId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: patientId,
      });
      return await this.fileRepo.save(row);
    } catch (error) {
      await this.storage.deleteObject(storagePath).catch(() => undefined);
      throw error;
    }
  }

  /** Signed URL for email download buttons (7-day expiry). */
  async getSignedUrlForEmail(fileRecord: FileRecord): Promise<string> {
    const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;
    const url = await this.storage.getSignedDownloadUrl({
      key: fileRecord.storagePath,
      filename: fileRecord.originalFilename,
      mimeType: fileRecord.mimeType ?? undefined,
      expiresIn: SEVEN_DAYS_SECONDS,
      contentDisposition: 'attachment',
    });

    if (url.startsWith('/')) {
      const base = (process.env.BACKEND_URL ?? '').replace(/\/+$/, '');
      return base ? `${base}${url}` : url;
    }

    return url;
  }
}

function rawField(row: Record<string, unknown>, key: string): unknown {
  if (key in row) return row[key];
  const found = Object.keys(row).find(
    (candidate) => candidate.toLowerCase() === key.toLowerCase(),
  );
  return found ? row[found] : undefined;
}

function rawString(row: Record<string, unknown>, key: string): string {
  const value = rawField(row, key);
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function rawDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function rawBool(value: unknown): boolean {
  return (
    value === true ||
    value === 1 ||
    value === '1' ||
    value === 't' ||
    value === 'true'
  );
}
