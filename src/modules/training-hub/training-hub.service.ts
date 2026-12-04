import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { parseInt, successResponse } from '@common/utils';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { MediaUploadService } from '@shared/storage';
import { Brackets, Repository } from 'typeorm';
import { CreateTrainingContentDto } from './dto/create-training-content.dto';
import { ListTrainingContentDto } from './dto/list-training-content.dto';
import { UpdateTrainingContentDto } from './dto/update-training-content.dto';
import {
  TrainingContent,
  TrainingContentStatus,
  TrainingContentType,
} from './entities/training-content.entity';

const HUB_ROLES = new Set([
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
]);

type UserSummary = {
  id: string;
  firstName: string | null;
  lastName: string | null;
};

@Injectable()
export class TrainingHubService {
  constructor(
    @InjectRepository(TrainingContent)
    private readonly contentRepo: Repository<TrainingContent>,
    private readonly filesService: FilesService,
    private readonly mediaUpload: MediaUploadService,
  ) {}

  private requireOrgId(user: AuthTokenPayload): string {
    if (!user.org_id) {
      throw new BadRequestException('Organization is required');
    }
    return user.org_id;
  }

  private roleSlug(user: AuthTokenPayload): string {
    return String(user.role ?? '').toUpperCase();
  }

  private userSummary(user: User | null | undefined): UserSummary | null {
    if (!user?.id) return null;
    return {
      id: user.id,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
    };
  }

  private matchesAudience(
    content: TrainingContent,
    user: AuthTokenPayload,
  ): boolean {
    const roles = content.audienceRoles ?? [];
    if (!roles.length) return true;
    const role = this.roleSlug(user);
    return roles.map((r) => r.toUpperCase()).includes(role);
  }

  private async resolveFileMedia(
    orgId: string,
    fileId: string | null,
  ): Promise<{
    url: string;
    mimeType: string | null;
    filename: string | null;
    expiresAt: Date;
  } | null> {
    if (!fileId) return null;
    try {
      const record = await this.filesService.findOneForOrg(fileId, orgId);
      if (record.relatedEntityType !== FileRelatedEntityType.TRAINING_CONTENT) {
        return null;
      }
      const expiresIn = 900;
      const url = await this.mediaUpload.resolveDisplayUrl(record.storagePath, {
        filename: record.originalFilename ?? undefined,
        mimeType: record.mimeType ?? undefined,
      });
      return {
        url,
        mimeType: record.mimeType,
        filename: record.originalFilename,
        expiresAt: new Date(Date.now() + expiresIn * 1000),
      };
    } catch {
      return null;
    }
  }

  private toDto(
    row: TrainingContent,
    media?: {
      mediaUrl?: string | null;
      captionsUrl?: string | null;
      downloadUrl?: string | null;
      mediaMimeType?: string | null;
      mediaFilename?: string | null;
    },
  ) {
    return {
      id: row.id,
      orgId: row.orgId,
      contentType: row.contentType,
      category: row.category,
      title: row.title,
      shortDescription: row.shortDescription,
      audienceRoles: row.audienceRoles ?? [],
      ownerName: row.ownerName,
      keywords: row.keywords ?? [],
      status: row.status,
      durationSeconds: row.durationSeconds,
      launchPath: row.launchPath,
      assetFileId: row.assetFileId,
      captionFileId: row.captionFileId,
      externalUrl: row.externalUrl,
      allowDownload: row.allowDownload,
      publishedAt: row.publishedAt,
      contentUpdatedAt: row.contentUpdatedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      createdBy: this.userSummary(row.creator),
      updatedBy: this.userSummary(row.updater),
      publishedBy: this.userSummary(row.publisher),
      mediaUrl: media?.mediaUrl ?? null,
      captionsUrl: media?.captionsUrl ?? null,
      downloadUrl: media?.downloadUrl ?? null,
      mediaMimeType: media?.mediaMimeType ?? null,
      mediaFilename: media?.mediaFilename ?? null,
    };
  }

  private applySearchFilters(
    qb: ReturnType<Repository<TrainingContent>['createQueryBuilder']>,
    dto: ListTrainingContentDto,
  ) {
    if (dto.contentType) {
      qb.andWhere('tc.contentType = :contentType', {
        contentType: dto.contentType,
      });
    }
    if (dto.category) {
      qb.andWhere('tc.category = :category', { category: dto.category });
    }
    if (dto.status) {
      qb.andWhere('tc.status = :status', { status: dto.status });
    }
    const q = dto.q?.trim();
    if (q) {
      qb.andWhere(
        new Brackets((where) => {
          where
            .where('tc.title ILIKE :q', { q: `%${q}%` })
            .orWhere('tc.shortDescription ILIKE :q', { q: `%${q}%` })
            .orWhere('tc.ownerName ILIKE :q', { q: `%${q}%` })
            .orWhere('CAST(tc.category AS text) ILIKE :q', { q: `%${q}%` })
            .orWhere('CAST(tc.keywords AS text) ILIKE :q', { q: `%${q}%` });
        }),
      );
    }
  }

  private async loadOrThrow(
    id: string,
    orgId: string,
  ): Promise<TrainingContent> {
    const row = await this.contentRepo.findOne({
      where: { id, orgId },
      relations: ['creator', 'updater', 'publisher'],
    });
    if (!row) throw new NotFoundException('Training content not found');
    return row;
  }

  private async assertAssetBelongs(
    orgId: string,
    fileId: string | null | undefined,
    contentId: string,
  ): Promise<void> {
    if (!fileId) return;
    const record = await this.filesService.findOneForOrg(fileId, orgId);
    if (
      record.relatedEntityType !== FileRelatedEntityType.TRAINING_CONTENT ||
      record.relatedEntityId !== contentId
    ) {
      throw new BadRequestException('Invalid training asset file');
    }
  }

  async create(dto: CreateTrainingContentDto, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const now = new Date();
    const launchPath =
      dto.contentType === TrainingContentType.SELF_GUIDED
        ? dto.launchPath?.trim() || '/training/dsp?mode=full'
        : dto.launchPath?.trim() || null;

    const row = this.contentRepo.create({
      orgId,
      contentType: dto.contentType,
      category: dto.category,
      title: dto.title.trim(),
      shortDescription: dto.shortDescription.trim(),
      audienceRoles: (dto.audienceRoles ?? []).map((r) => r.toUpperCase()),
      ownerName: dto.ownerName.trim(),
      keywords: (dto.keywords ?? []).map((k) => k.trim()).filter(Boolean),
      status: TrainingContentStatus.DRAFT,
      durationSeconds: dto.durationSeconds ?? null,
      launchPath,
      assetFileId: null,
      captionFileId: null,
      externalUrl: dto.externalUrl?.trim() || null,
      allowDownload: dto.allowDownload ?? true,
      contentUpdatedAt: now,
      createdBy: user.id ?? null,
      updatedBy: user.id ?? null,
    });
    const saved = await this.contentRepo.save(row);

    if (dto.assetFileId || dto.captionFileId) {
      await this.assertAssetBelongs(orgId, dto.assetFileId, saved.id);
      await this.assertAssetBelongs(orgId, dto.captionFileId, saved.id);
      saved.assetFileId = dto.assetFileId ?? null;
      saved.captionFileId = dto.captionFileId ?? null;
      await this.contentRepo.save(saved);
    }

    const full = await this.loadOrThrow(saved.id, orgId);
    return successResponse(this.toDto(full), 'Training content created');
  }

  async listAdmin(dto: ListTrainingContentDto, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const page = Math.max(1, parseInt(dto.page) ?? 1);
    const limit = Math.min(100, Math.max(1, parseInt(dto.limit) ?? 20));

    const qb = this.contentRepo
      .createQueryBuilder('tc')
      .leftJoinAndSelect('tc.creator', 'creator')
      .leftJoinAndSelect('tc.updater', 'updater')
      .leftJoinAndSelect('tc.publisher', 'publisher')
      .where('tc.orgId = :orgId', { orgId });

    this.applySearchFilters(qb, dto);
    qb.orderBy('tc.contentUpdatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [rows, total] = await qb.getManyAndCount();
    return successResponse(
      {
        items: rows.map((row) => this.toDto(row)),
        total,
        page,
        limit,
      },
      'Training content list',
    );
  }

  async getAdmin(id: string, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const row = await this.loadOrThrow(id, orgId);
    const media = await this.buildMediaPayload(orgId, row, true);
    return successResponse(this.toDto(row, media), 'Training content detail');
  }

  async update(
    id: string,
    dto: UpdateTrainingContentDto,
    user: AuthTokenPayload,
  ) {
    const orgId = this.requireOrgId(user);
    const row = await this.loadOrThrow(id, orgId);

    if (dto.contentType !== undefined) row.contentType = dto.contentType;
    if (dto.category !== undefined) row.category = dto.category;
    if (dto.title !== undefined) row.title = dto.title.trim();
    if (dto.shortDescription !== undefined) {
      row.shortDescription = dto.shortDescription.trim();
    }
    if (dto.audienceRoles !== undefined) {
      row.audienceRoles = dto.audienceRoles.map((r) => r.toUpperCase());
    }
    if (dto.ownerName !== undefined) row.ownerName = dto.ownerName.trim();
    if (dto.keywords !== undefined) {
      row.keywords = dto.keywords.map((k) => k.trim()).filter(Boolean);
    }
    if (dto.durationSeconds !== undefined) {
      row.durationSeconds = dto.durationSeconds;
    }
    if (dto.launchPath !== undefined) {
      row.launchPath = dto.launchPath?.trim() || null;
    }
    if (dto.externalUrl !== undefined) {
      row.externalUrl = dto.externalUrl?.trim() || null;
    }
    if (dto.allowDownload !== undefined) {
      row.allowDownload = dto.allowDownload;
    }
    if (dto.assetFileId !== undefined) {
      await this.assertAssetBelongs(orgId, dto.assetFileId, row.id);
      row.assetFileId = dto.assetFileId;
    }
    if (dto.captionFileId !== undefined) {
      await this.assertAssetBelongs(orgId, dto.captionFileId, row.id);
      row.captionFileId = dto.captionFileId;
    }

    if (
      row.contentType === TrainingContentType.SELF_GUIDED &&
      !row.launchPath
    ) {
      row.launchPath = '/training/dsp?mode=full';
    }

    row.updatedBy = user.id ?? null;
    row.contentUpdatedAt = new Date();
    await this.contentRepo.save(row);

    const full = await this.loadOrThrow(id, orgId);
    return successResponse(this.toDto(full), 'Training content updated');
  }

  async publish(id: string, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const row = await this.loadOrThrow(id, orgId);

    if (
      row.contentType === TrainingContentType.VIDEO &&
      !row.assetFileId &&
      !row.externalUrl
    ) {
      throw new BadRequestException(
        'Video content requires an uploaded file or external URL before publish',
      );
    }
    if (
      (row.contentType === TrainingContentType.SOP_GUIDE ||
        row.contentType === TrainingContentType.QUICK_RESOURCE) &&
      !row.assetFileId &&
      !row.externalUrl
    ) {
      throw new BadRequestException(
        'Resource content requires a file or external URL before publish',
      );
    }
    if (
      row.contentType === TrainingContentType.SELF_GUIDED &&
      !row.launchPath
    ) {
      row.launchPath = '/training/dsp?mode=full';
    }

    const now = new Date();
    row.status = TrainingContentStatus.PUBLISHED;
    row.publishedAt = now;
    row.publishedBy = user.id ?? null;
    row.updatedBy = user.id ?? null;
    row.contentUpdatedAt = now;
    await this.contentRepo.save(row);

    const full = await this.loadOrThrow(id, orgId);
    return successResponse(this.toDto(full), 'Training content published');
  }

  async archive(id: string, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const row = await this.loadOrThrow(id, orgId);
    row.status = TrainingContentStatus.ARCHIVED;
    row.updatedBy = user.id ?? null;
    row.contentUpdatedAt = new Date();
    await this.contentRepo.save(row);
    const full = await this.loadOrThrow(id, orgId);
    return successResponse(this.toDto(full), 'Training content archived');
  }

  async uploadAsset(
    id: string,
    user: AuthTokenPayload,
    file: Express.Multer.File | undefined,
    kind: 'asset' | 'caption' = 'asset',
  ) {
    const orgId = this.requireOrgId(user);
    if (!file) throw new BadRequestException('File is required');
    const row = await this.loadOrThrow(id, orgId);

    if (row.contentType === TrainingContentType.SELF_GUIDED) {
      throw new BadRequestException(
        'Self-guided training does not use uploaded files',
      );
    }

    if (kind === 'caption' && row.contentType !== TrainingContentType.VIDEO) {
      throw new BadRequestException('Captions are only supported for videos');
    }

    const profile =
      kind === 'caption'
        ? ('trainingCaption' as const)
        : row.contentType === TrainingContentType.VIDEO
          ? ('trainingVideo' as const)
          : ('documentsAndImages' as const);

    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: user.id ?? null,
      relatedEntityType: FileRelatedEntityType.TRAINING_CONTENT,
      relatedEntityId: row.id,
      files: [file],
      profile,
      documentType: kind === 'caption' ? 'TRAINING_CAPTION' : 'TRAINING_ASSET',
    });
    const uploaded = saved[0];
    if (!uploaded) throw new BadRequestException('Upload failed');

    if (kind === 'caption') {
      row.captionFileId = uploaded.id;
    } else {
      row.assetFileId = uploaded.id;
    }
    row.updatedBy = user.id ?? null;
    row.contentUpdatedAt = new Date();
    await this.contentRepo.save(row);

    const full = await this.loadOrThrow(id, orgId);
    const media = await this.buildMediaPayload(orgId, full, true);
    return successResponse(this.toDto(full, media), 'Training asset uploaded');
  }

  private async buildMediaPayload(
    orgId: string,
    row: TrainingContent,
    includeDownload: boolean,
  ) {
    const asset = await this.resolveFileMedia(orgId, row.assetFileId);
    const captions = await this.resolveFileMedia(orgId, row.captionFileId);
    const downloadUrl =
      includeDownload && row.allowDownload
        ? (asset?.url ?? row.externalUrl ?? null)
        : null;
    return {
      mediaUrl: asset?.url ?? row.externalUrl ?? null,
      captionsUrl: captions?.url ?? null,
      downloadUrl,
      mediaMimeType: asset?.mimeType ?? null,
      mediaFilename: asset?.filename ?? null,
    };
  }

  /**
   * Single source of truth for what a learner may see: same org, published,
   * and an audience that is empty or includes the learner's role. The catalog
   * (`listForMe`, `listRecentForMe`) and the single-item paths (`getForMe`,
   * `getMediaForMe`) all build on this query so any item the catalog lists is
   * also retrievable by id (#1299).
   */
  private learnerBaseQb(orgId: string, user: AuthTokenPayload) {
    const qb = this.contentRepo
      .createQueryBuilder('tc')
      .leftJoinAndSelect('tc.creator', 'creator')
      .leftJoinAndSelect('tc.updater', 'updater')
      .leftJoinAndSelect('tc.publisher', 'publisher')
      .where('tc.orgId = :orgId', { orgId })
      .andWhere('tc.status = :status', {
        status: TrainingContentStatus.PUBLISHED,
      });

    const role = this.roleSlug(user);
    qb.andWhere(
      new Brackets((where) => {
        where
          .where('cardinality(tc.audience_roles) = 0')
          .orWhere(':role = ANY(tc.audience_roles)', { role });
      }),
    );
    return qb;
  }

  private async mapLearnerItems(orgId: string, rows: TrainingContent[]) {
    return Promise.all(
      rows.map(async (row) => {
        if (
          row.contentType === TrainingContentType.VIDEO &&
          (row.assetFileId || row.externalUrl)
        ) {
          const media = await this.buildMediaPayload(orgId, row, false);
          return this.toDto(row, media);
        }
        return this.toDto(row);
      }),
    );
  }

  async listForMe(dto: ListTrainingContentDto, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    if (!HUB_ROLES.has(this.roleSlug(user) as Roles)) {
      throw new NotFoundException('Training content not found');
    }

    const page = Math.max(1, parseInt(dto.page) ?? 1);
    const limit = Math.min(100, Math.max(1, parseInt(dto.limit) ?? 50));
    const qb = this.learnerBaseQb(orgId, user);
    this.applySearchFilters(qb, { ...dto, status: undefined });
    qb.orderBy('tc.contentUpdatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const items = await this.mapLearnerItems(orgId, rows);
    return successResponse(
      {
        items,
        total,
        page,
        limit,
      },
      'Training hub catalog',
    );
  }

  async listRecentForMe(user: AuthTokenPayload, limitRaw?: string) {
    const orgId = this.requireOrgId(user);
    const limit = Math.min(20, Math.max(1, parseInt(limitRaw) ?? 8));
    const qb = this.learnerBaseQb(orgId, user);
    qb.orderBy('tc.contentUpdatedAt', 'DESC').take(limit);
    const rows = await qb.getMany();
    const items = await this.mapLearnerItems(orgId, rows);
    return successResponse(items, 'Recently updated training');
  }

  /**
   * Load one learner-visible item with exactly the catalog predicate
   * (`learnerBaseQb`) plus the id, so detail and media never apply a stricter
   * org/status/audience rule than the list. 404 when it is not visible.
   */
  private async loadForLearnerOrThrow(
    id: string,
    user: AuthTokenPayload,
  ): Promise<{ orgId: string; row: TrainingContent }> {
    const orgId = this.requireOrgId(user);
    const row = await this.learnerBaseQb(orgId, user)
      .andWhere('tc.id = :id', { id })
      .getOne();
    if (
      !row ||
      row.status !== TrainingContentStatus.PUBLISHED ||
      !this.matchesAudience(row, user)
    ) {
      throw new NotFoundException('Training content not found');
    }
    return { orgId, row };
  }

  async getForMe(id: string, user: AuthTokenPayload) {
    const { orgId, row } = await this.loadForLearnerOrThrow(id, user);
    const media = await this.buildMediaPayload(
      orgId,
      row,
      Boolean(row.allowDownload),
    );
    return successResponse(this.toDto(row, media), 'Training content detail');
  }

  async getMediaForMe(id: string, user: AuthTokenPayload) {
    const { orgId, row } = await this.loadForLearnerOrThrow(id, user);
    return this.buildMediaResponse(orgId, row, 'Training media');
  }

  /**
   * Admin preview: signed media URLs for any status (draft, published,
   * archived) so the learner layout can be rendered before publish.
   * Pure read — never changes status, publish audit fields, or tracking.
   */
  async getPreviewMedia(id: string, user: AuthTokenPayload) {
    const orgId = this.requireOrgId(user);
    const row = await this.loadOrThrow(id, orgId);
    return this.buildMediaResponse(orgId, row, 'Training preview media');
  }

  private async buildMediaResponse(
    orgId: string,
    row: TrainingContent,
    message: string,
  ) {
    const media = await this.buildMediaPayload(
      orgId,
      row,
      Boolean(row.allowDownload),
    );
    if (!media.mediaUrl && !row.externalUrl) {
      throw new NotFoundException('Training media not available');
    }
    return successResponse(
      {
        url: media.mediaUrl,
        captionsUrl: media.captionsUrl,
        downloadUrl: media.downloadUrl,
        mimeType: media.mediaMimeType,
        filename: media.mediaFilename,
        allowDownload: row.allowDownload,
        externalUrl: row.externalUrl,
        expiresAt: new Date(Date.now() + 900 * 1000),
      },
      message,
    );
  }
}

// Local alias so userSummary typing works without importing User entity shape fully.
type User = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
};
