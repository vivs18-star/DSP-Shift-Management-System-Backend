import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MediaUploadService, StorageService } from '@shared/storage';
import type { Response } from 'express';
import { pipeline } from 'stream/promises';
import { Role } from '@modules/roles/entities/role.entity';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type {
  CreateReleaseDto,
  ListReleasesAdminDto,
  ReleaseUpdateItemDto,
  UpdateReleaseDto,
} from './dto/release-update.dto';
import { ReleaseRoleTarget } from './entities/release-role-target.entity';
import { ReleaseUpdate } from './entities/release-update.entity';
import { ReleaseUpdateRead } from './entities/release-update-read.entity';
import { Release } from './entities/release.entity';
import { slugifyFeatureKey } from './utils/slugify-feature-key';

export type ReleaseUpdateUserDto = {
  id: string;
  releaseId: string;
  featureKey: string;
  title: string;
  summary: string;
  category: string;
  module: string | null;
  videoUrl: string | null;
  hasVideo: boolean;
  videoUploaded: boolean;
  docsUrl: string | null;
  sortOrder: number;
  viewed: boolean;
  watched: boolean;
};

export type ReleaseUpdateAdminDto = ReleaseUpdateUserDto & {
  videoOriginalName: string | null;
  videoByteSize: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ReleaseUserDto = {
  id: string;
  version: string;
  title: string | null;
  releasedAt: string;
  updates: ReleaseUpdateUserDto[];
};

export type ReleaseAdminDto = ReleaseUserDto & {
  published: boolean;
  targetAllUsers: boolean;
  roleIds: string[];
  createdAt: string;
  updatedAt: string;
  updates: ReleaseUpdateAdminDto[];
};

@Injectable()
export class ReleaseUpdateService {
  constructor(
    @InjectRepository(Release)
    private readonly releaseRepository: Repository<Release>,
    @InjectRepository(ReleaseUpdate)
    private readonly releaseUpdateRepository: Repository<ReleaseUpdate>,
    @InjectRepository(ReleaseUpdateRead)
    private readonly releaseUpdateReadRepository: Repository<ReleaseUpdateRead>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    private readonly dataSource: DataSource,
    private readonly mediaUploadService: MediaUploadService,
    private readonly storageService: StorageService,
  ) {}

  async listForAdmin(params: ListReleasesAdminDto): Promise<{
    rows: ReleaseAdminDto[];
    total: number;
    currentPage: number;
    pageSize: number;
  }> {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 10));

    /**
     * Paging runs on the parent alone. Selecting the `updates` collection here
     * would make the page window count joined rows instead of releases, so a
     * release with many updates would push later releases off the page and out
     * of the total. Filters use EXISTS so they need no join either.
     */
    const qb = this.releaseRepository.createQueryBuilder('rel');

    if (params.search?.trim()) {
      qb.andWhere(
        `(rel.title ILIKE :search OR rel.version ILIKE :search OR EXISTS (
          SELECT 1 FROM release_updates searched_update
          WHERE searched_update.release_id = rel.id
            AND (
              searched_update.title ILIKE :search
              OR searched_update.summary ILIKE :search
              OR searched_update.module ILIKE :search
            )
        ))`,
        { search: `%${params.search.trim()}%` },
      );
    }
    if (params.category) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM release_updates category_update
          WHERE category_update.release_id = rel.id
            AND category_update.category = :category
        )`,
        { category: params.category },
      );
    }

    const total = await qb.clone().getCount();

    const pageRows = await qb
      .clone()
      .select('rel.id', 'id')
      .orderBy('rel.releasedAt', 'DESC')
      .addOrderBy('rel.version', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<{ id: string }>();

    const ids = pageRows.map((row) => row.id);
    if (ids.length === 0) {
      return { rows: [], total, currentPage: page, pageSize: limit };
    }

    const rows = await this.releaseRepository
      .createQueryBuilder('rel')
      .leftJoinAndSelect('rel.updates', 'update')
      .leftJoinAndSelect('rel.roleTargets', 'roleTarget')
      .where('rel.id IN (:...ids)', { ids })
      .orderBy('rel.releasedAt', 'DESC')
      .addOrderBy('rel.version', 'DESC')
      .addOrderBy('update.sortOrder', 'ASC')
      .getMany();

    return {
      rows: rows.map((row) => this.toAdminDto(row)),
      total,
      currentPage: page,
      pageSize: limit,
    };
  }

  async findOneForAdmin(id: string): Promise<ReleaseAdminDto> {
    return this.toAdminDto(await this.findRelease(id));
  }

  async createManual(
    dto: CreateReleaseDto,
    actorUserId: string,
  ): Promise<ReleaseAdminDto> {
    this.validateUpdatePayload(dto.updates, false);
    const roleIds = await this.resolveAudienceRoleIds(dto);

    const savedId = await this.dataSource.transaction(async (manager) => {
      await this.assertUniqueVersion(manager, dto.version.trim());
      const release = await manager.getRepository(Release).save(
        manager.getRepository(Release).create({
          version: dto.version.trim(),
          title: this.nullableTrim(dto.title),
          releasedAt: new Date(dto.releasedAt),
          published: true,
          targetAllUsers: roleIds.length === 0,
          createdBy: actorUserId,
          updatedBy: actorUserId,
        }),
      );
      await this.saveNestedUpdates(
        manager,
        release.id,
        dto.updates,
        actorUserId,
        new Map(),
      );
      await this.replaceRoleTargets(manager, release.id, roleIds);
      return release.id;
    });

    // Authors should not get the What’s New popup for a release they just published.
    await this.markReleaseSeenForUser(actorUserId, savedId);
    return this.findOneForAdmin(savedId);
  }

  async updateManual(
    id: string,
    dto: UpdateReleaseDto,
    actorUserId: string,
  ): Promise<ReleaseAdminDto> {
    this.validateUpdatePayload(dto.updates, true);
    const roleIds = await this.resolveAudienceRoleIds(dto);
    const storageKeysToDelete: string[] = [];

    await this.dataSource.transaction(async (manager) => {
      const releaseRepository = manager.getRepository(Release);
      const release = await releaseRepository.findOne({
        where: { id },
        relations: { updates: true },
      });
      if (!release) {
        throw new NotFoundException('Release not found');
      }

      const version = dto.version.trim();
      if (version !== release.version) {
        await this.assertUniqueVersion(manager, version, release.id);
      }

      const existingById = new Map(
        release.updates.map((update) => [update.id, update]),
      );
      const incomingIds = dto.updates
        .map((update) => update.id)
        .filter((updateId): updateId is string => Boolean(updateId));
      const invalidId = incomingIds.find(
        (updateId) => !existingById.has(updateId),
      );
      if (invalidId) {
        throw new BadRequestException(
          'Every update id must belong to the selected release',
        );
      }

      release.version = version;
      release.title = this.nullableTrim(dto.title);
      release.releasedAt = new Date(dto.releasedAt);
      release.published = true;
      release.targetAllUsers = roleIds.length === 0;
      release.updatedBy = actorUserId;
      await releaseRepository.save(release);

      await this.saveNestedUpdates(
        manager,
        release.id,
        dto.updates,
        actorUserId,
        existingById,
        storageKeysToDelete,
      );
      await this.replaceRoleTargets(manager, release.id, roleIds);

      const retainedIds = new Set(incomingIds);
      const omitted = release.updates.filter(
        (update) => !retainedIds.has(update.id),
      );
      storageKeysToDelete.push(
        ...omitted
          .map((update) => update.videoStorageKey)
          .filter((key): key is string => Boolean(key)),
      );
      if (omitted.length > 0) {
        await manager.getRepository(ReleaseUpdate).remove(omitted);
      }
    });

    await this.deleteStoredVideos(storageKeysToDelete);
    // Saving republishes; dismiss for the editor so the popup does not open on them.
    await this.markReleaseSeenForUser(actorUserId, id);
    return this.findOneForAdmin(id);
  }

  async deleteRelease(id: string): Promise<{ id: string }> {
    const release = await this.findRelease(id);
    const storageKeys = release.updates
      .map((update) => update.videoStorageKey)
      .filter((key): key is string => Boolean(key));
    await this.releaseRepository.remove(release);
    await this.deleteStoredVideos(storageKeys);
    return { id };
  }

  async uploadVideo(
    id: string,
    file: Express.Multer.File | undefined,
    actor: { userId: string },
  ): Promise<ReleaseUpdateAdminDto> {
    if (!file) {
      throw new BadRequestException('Video file is required');
    }
    if (
      !new Set(['video/mp4', 'video/webm', 'video/quicktime']).has(
        file.mimetype,
      )
    ) {
      throw new BadRequestException('Upload MP4, WebM, or MOV video');
    }

    const row = await this.findReleaseUpdate(id);
    const oldStorageKey = row.videoStorageKey;
    const uploaded = await this.mediaUploadService.uploadReleaseVideo({
      releaseUpdateId: row.id,
      file,
    });

    row.videoUrl = null;
    row.videoStorageKey = uploaded.key;
    row.videoOriginalName = file.originalname.slice(0, 255);
    row.videoMimeType = file.mimetype;
    row.videoByteSize = String(uploaded.byteSize);
    row.updatedBy = actor.userId;

    try {
      const saved = await this.releaseUpdateRepository.save(row);
      if (oldStorageKey && oldStorageKey !== uploaded.key) {
        await this.mediaUploadService.deleteStoredPath(oldStorageKey);
      }
      return this.toAdminUpdateDto(saved);
    } catch (error) {
      await this.mediaUploadService.deleteStoredPath(uploaded.key);
      throw error;
    }
  }

  async removeVideo(
    id: string,
    actorUserId: string,
  ): Promise<ReleaseUpdateAdminDto> {
    const row = await this.findReleaseUpdate(id);
    const storageKey = row.videoStorageKey;
    row.videoUrl = null;
    this.clearStoredVideo(row);
    row.updatedBy = actorUserId;
    const saved = await this.releaseUpdateRepository.save(row);
    if (storageKey) {
      await this.mediaUploadService.deleteStoredPath(storageKey);
    }
    return this.toAdminUpdateDto(saved);
  }

  async listUnseenForUser(
    userId: string,
    roleId?: string | null,
  ): Promise<ReleaseUserDto[]> {
    const releases = await this.findPublishedReleases(userId, roleId);
    return releases
      .filter(({ release }) => release.createdBy !== userId)
      .map(({ release, reads }) => ({
        ...this.toUserDto(release, reads),
        updates: release.updates
          .filter((update) => !reads.has(update.id))
          .map((update) => this.toUserUpdateDto(update, undefined)),
      }))
      .filter((release) => release.updates.length > 0);
  }

  async listAllForUser(
    userId: string,
    roleId?: string | null,
  ): Promise<ReleaseUserDto[]> {
    const releases = await this.findPublishedReleases(userId, roleId);
    return releases.map(({ release, reads }) => this.toUserDto(release, reads));
  }

  /**
   * Admin preview: stream an uploaded release video regardless of audience.
   * Pure read — never writes read receipts or sends notifications.
   */
  async streamVideoForAdmin(id: string, res: Response): Promise<void> {
    const row = await this.findReleaseUpdate(id);
    if (!row.videoStorageKey) {
      throw new NotFoundException('Uploaded release video not found');
    }
    const stream = await this.storageService.getObjectStream(
      row.videoStorageKey,
    );
    res.setHeader('Content-Type', row.videoMimeType || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=300');
    await pipeline(stream, res);
  }

  async streamPublishedVideo(
    id: string,
    res: Response,
    roleId?: string | null,
  ): Promise<void> {
    const row = await this.releaseUpdateRepository
      .createQueryBuilder('update')
      .innerJoinAndSelect('update.release', 'release')
      .leftJoinAndSelect('release.roleTargets', 'roleTarget')
      .where('update.id = :id', { id })
      .andWhere('release.published = true')
      .getOne();
    if (!row?.videoStorageKey || !this.isAudienceForRole(row.release, roleId)) {
      throw new NotFoundException('Uploaded release video not found');
    }
    const stream = await this.storageService.getObjectStream(
      row.videoStorageKey,
    );
    res.setHeader('Content-Type', row.videoMimeType || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=300');
    await pipeline(stream, res);
  }

  async markViewed(
    id: string,
    userId: string,
    watched = false,
    roleId?: string | null,
  ): Promise<{ id: string }> {
    this.requireUserId(userId);
    const update = await this.releaseUpdateRepository.findOne({
      where: { id },
      relations: { release: { roleTargets: true } },
    });
    if (
      !update?.release.published ||
      !this.isAudienceForRole(update.release, roleId)
    ) {
      throw new NotFoundException('Release update not found');
    }

    const now = new Date();
    let read = await this.releaseUpdateReadRepository.findOne({
      where: { releaseUpdateId: id, userId },
    });
    if (!read) {
      read = this.releaseUpdateReadRepository.create({
        releaseUpdateId: id,
        userId,
        openedAt: now,
        watchedAt: watched ? now : null,
      });
    } else if (watched && !read.watchedAt) {
      read.watchedAt = now;
    }
    await this.releaseUpdateReadRepository.save(read);
    return { id };
  }

  async dismissForUser(
    userId: string,
    releaseIds?: string[],
    roleId?: string | null,
  ): Promise<{ dismissed: number }> {
    this.requireUserId(userId);
    const where = releaseIds?.length
      ? { id: In(releaseIds), published: true }
      : { published: true };
    const releases = (
      await this.releaseRepository.find({
        where,
        relations: { updates: true, roleTargets: true },
      })
    ).filter((release) => this.isAudienceForRole(release, roleId));
    const updateIds = releases.flatMap((release) =>
      release.updates.map((update) => update.id),
    );
    if (updateIds.length === 0) return { dismissed: 0 };

    return {
      dismissed: await this.insertMissingReads(userId, updateIds),
    };
  }

  /**
   * Marks every nested update as opened for a user, ignoring audience filters.
   * Used so publishers/editors never get the What’s New popup for their own save.
   */
  private async markReleaseSeenForUser(
    userId: string,
    releaseId: string,
  ): Promise<void> {
    this.requireUserId(userId);
    const release = await this.releaseRepository.findOne({
      where: { id: releaseId },
      relations: { updates: true },
    });
    if (!release?.updates.length) return;
    await this.insertMissingReads(
      userId,
      release.updates.map((update) => update.id),
    );
  }

  private async insertMissingReads(
    userId: string,
    updateIds: string[],
  ): Promise<number> {
    if (updateIds.length === 0) return 0;
    const existing = await this.releaseUpdateReadRepository.find({
      where: { userId, releaseUpdateId: In(updateIds) },
    });
    const existingIds = new Set(existing.map((read) => read.releaseUpdateId));
    const now = new Date();
    const toInsert = updateIds
      .filter((updateId) => !existingIds.has(updateId))
      .map((releaseUpdateId) =>
        this.releaseUpdateReadRepository.create({
          releaseUpdateId,
          userId,
          openedAt: now,
          watchedAt: null,
        }),
      );
    if (toInsert.length > 0) {
      await this.releaseUpdateReadRepository.save(toInsert);
    }
    return toInsert.length;
  }

  private async saveNestedUpdates(
    manager: EntityManager,
    releaseId: string,
    items: ReleaseUpdateItemDto[],
    actorUserId: string,
    existingById: Map<string, ReleaseUpdate>,
    storageKeysToDelete: string[] = [],
  ): Promise<void> {
    const repository = manager.getRepository(ReleaseUpdate);
    for (const [sortOrder, item] of items.entries()) {
      const featureKey = slugifyFeatureKey(item.title);
      const existing = item.id ? existingById.get(item.id) : undefined;
      const update =
        existing ??
        repository.create({
          releaseId,
          createdBy: actorUserId,
          videoStorageKey: null,
          videoOriginalName: null,
          videoMimeType: null,
          videoByteSize: null,
        });

      update.featureKey = featureKey;
      update.title = item.title.trim();
      update.summary = item.summary.trim();
      update.category = item.category;
      update.module = this.nullableTrim(item.module);
      update.docsUrl = this.nullableTrim(item.docsUrl);
      update.sortOrder = sortOrder;
      update.updatedBy = actorUserId;

      if (item.videoUrl !== undefined) {
        update.videoUrl = this.nullableTrim(item.videoUrl);
        if (update.videoUrl && update.videoStorageKey) {
          storageKeysToDelete.push(update.videoStorageKey);
          this.clearStoredVideo(update);
          update.videoUrl = this.nullableTrim(item.videoUrl);
        }
      } else if (!existing) {
        update.videoUrl = null;
      }
      await repository.save(update);
    }
  }

  private validateUpdatePayload(
    items: ReleaseUpdateItemDto[],
    allowIds: boolean,
  ): void {
    const slugs = items.map((item) => slugifyFeatureKey(item.title));
    if (slugs.some((slug) => !slug)) {
      throw new BadRequestException(
        'Update titles must contain letters or numbers',
      );
    }
    if (new Set(slugs).size !== slugs.length) {
      throw new ConflictException(
        'Update titles must have unique feature keys within a release',
      );
    }
    const ids = items
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id));
    if (!allowIds && ids.length > 0) {
      throw new BadRequestException('New releases cannot include update ids');
    }
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Update ids must be unique');
    }
  }

  private async findPublishedReleases(
    userId: string,
    roleId?: string | null,
  ): Promise<
    Array<{
      release: Release;
      reads: Map<string, ReleaseUpdateRead>;
    }>
  > {
    this.requireUserId(userId);
    const published = await this.releaseRepository.find({
      where: { published: true },
      relations: { updates: true, roleTargets: true },
      order: {
        releasedAt: 'DESC',
        version: 'DESC',
        updates: { sortOrder: 'ASC' },
      },
    });
    const releases = published.filter((release) =>
      this.isAudienceForRole(release, roleId),
    );
    const updateIds = releases.flatMap((release) =>
      release.updates.map((update) => update.id),
    );
    const reads =
      updateIds.length > 0
        ? await this.releaseUpdateReadRepository.find({
            where: { userId, releaseUpdateId: In(updateIds) },
          })
        : [];
    const readByUpdateId = new Map(
      reads.map((read) => [read.releaseUpdateId, read]),
    );
    return releases.map((release) => ({
      release,
      reads: readByUpdateId,
    }));
  }

  private toUserDto(
    release: Release,
    reads: Map<string, ReleaseUpdateRead>,
  ): ReleaseUserDto {
    return {
      id: release.id,
      version: release.version,
      title: release.title,
      releasedAt: release.releasedAt.toISOString(),
      updates: release.updates.map((update) =>
        this.toUserUpdateDto(update, reads.get(update.id)),
      ),
    };
  }

  private toUserUpdateDto(
    row: ReleaseUpdate,
    read: ReleaseUpdateRead | undefined,
  ): ReleaseUpdateUserDto {
    return {
      id: row.id,
      releaseId: row.releaseId,
      featureKey: row.featureKey,
      title: row.title,
      summary: row.summary,
      category: row.category,
      module: row.module,
      videoUrl: row.videoUrl,
      hasVideo: Boolean(row.videoUrl || row.videoStorageKey),
      videoUploaded: Boolean(row.videoStorageKey),
      docsUrl: row.docsUrl,
      sortOrder: row.sortOrder,
      viewed: Boolean(read),
      watched: Boolean(read?.watchedAt),
    };
  }

  private toAdminDto(release: Release): ReleaseAdminDto {
    return {
      id: release.id,
      version: release.version,
      title: release.title,
      releasedAt: release.releasedAt.toISOString(),
      published: release.published,
      targetAllUsers: release.targetAllUsers,
      roleIds: (release.roleTargets ?? []).map((target) => target.roleId),
      createdAt: release.createdAt.toISOString(),
      updatedAt: release.updatedAt.toISOString(),
      updates: release.updates.map((update) => this.toAdminUpdateDto(update)),
    };
  }

  private toAdminUpdateDto(row: ReleaseUpdate): ReleaseUpdateAdminDto {
    return {
      ...this.toUserUpdateDto(row, undefined),
      videoOriginalName: row.videoOriginalName,
      videoByteSize: row.videoByteSize ? Number(row.videoByteSize) : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async findRelease(id: string): Promise<Release> {
    const release = await this.releaseRepository.findOne({
      where: { id },
      relations: { updates: true, roleTargets: true },
      order: { updates: { sortOrder: 'ASC' } },
    });
    if (!release) throw new NotFoundException('Release not found');
    return release;
  }

  private async findReleaseUpdate(id: string): Promise<ReleaseUpdate> {
    const update = await this.releaseUpdateRepository.findOne({
      where: { id },
    });
    if (!update) throw new NotFoundException('Release update not found');
    return update;
  }

  private isAudienceForRole(release: Release, roleId?: string | null): boolean {
    if (release.targetAllUsers !== false) return true;
    if (!roleId) return false;
    return (release.roleTargets ?? []).some(
      (target) => target.roleId === roleId,
    );
  }

  private async resolveAudienceRoleIds(
    dto: Pick<CreateReleaseDto, 'targetAllUsers' | 'roleIds'>,
  ): Promise<string[]> {
    const targetAllUsers = dto.targetAllUsers !== false;
    if (targetAllUsers) return [];
    const roleIds = [...new Set(dto.roleIds ?? [])];
    if (roleIds.length === 0) {
      throw new BadRequestException(
        'Select at least one role when targeting specific roles',
      );
    }
    const count = await this.roleRepository.count({
      where: { id: In(roleIds) },
    });
    if (count !== roleIds.length) {
      throw new BadRequestException('One or more selected roles are invalid');
    }
    return roleIds;
  }

  private async replaceRoleTargets(
    manager: EntityManager,
    releaseId: string,
    roleIds: string[],
  ): Promise<void> {
    const repository = manager.getRepository(ReleaseRoleTarget);
    await repository.delete({ releaseId });
    if (roleIds.length === 0) return;
    await repository.save(
      roleIds.map((roleId) => repository.create({ releaseId, roleId })),
    );
  }

  private async assertUniqueVersion(
    manager: EntityManager,
    version: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await manager.getRepository(Release).findOne({
      where: { version },
      select: ['id'],
    });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException('A release with this version already exists');
    }
  }

  private clearStoredVideo(update: ReleaseUpdate): void {
    update.videoStorageKey = null;
    update.videoOriginalName = null;
    update.videoMimeType = null;
    update.videoByteSize = null;
  }

  private async deleteStoredVideos(storageKeys: string[]): Promise<void> {
    await Promise.all(
      [...new Set(storageKeys)].map((key) =>
        this.mediaUploadService.deleteStoredPath(key),
      ),
    );
  }

  private requireUserId(userId: string): void {
    if (!userId) throw new UnauthorizedException('User required');
  }

  private nullableTrim(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  }
}
