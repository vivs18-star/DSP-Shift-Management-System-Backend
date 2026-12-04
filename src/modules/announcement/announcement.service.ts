/* eslint-disable @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import {
  Announcement,
  AnnouncementPriority,
} from './entities/announcement.entity';
import {
  AnnouncementTarget,
  AnnouncementTargetType,
} from './entities/announcement-target.entity';
import {
  AnnouncementReaction,
  AnnouncementReactionEmoji,
} from './entities/announcement-reaction.entity';
import { AnnouncementRead } from './entities/announcement-read.entity';
import { AnnouncementComment } from './entities/announcement-comment.entity';
import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { FilesService } from '@modules/files/files.service';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto';
import { ListAnnouncementsDto } from './dto/list-announcements.dto';
import { AddAnnouncementCommentDto } from './dto/add-announcement-comment.dto';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  comparePriorityDesc,
  computeEngagementBuckets,
  computeEngagementBucketsFromReads,
  computeViewerListsFromReads,
  engagementCountsFromBuckets,
  isUserTargetedByAnnouncement,
} from './announcement-targeting.util';
import { EventsService } from '@modules/events/events.service';
import { Roles } from '@common/constants';
import { DEFAULT_PREFERRED_LANGUAGE } from '@common/constants/preferred-language';
import { TranslationService } from '@shared/translation/translation.service';
import { MediaUploadService } from '@shared/storage';

interface TargetInput {
  userIds?: string[];
  roleIds?: string[];
  groupIds?: string[];
}

@Injectable()
export class AnnouncementService {
  constructor(
    @InjectRepository(Announcement)
    private readonly announcementRepository: Repository<Announcement>,
    @InjectRepository(AnnouncementTarget)
    private readonly targetRepository: Repository<AnnouncementTarget>,
    @InjectRepository(AnnouncementReaction)
    private readonly reactionRepository: Repository<AnnouncementReaction>,
    @InjectRepository(AnnouncementRead)
    private readonly readRepository: Repository<AnnouncementRead>,
    @InjectRepository(AnnouncementComment)
    private readonly commentRepository: Repository<AnnouncementComment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
    @InjectRepository(Group)
    private readonly groupRepository: Repository<Group>,
    @InjectRepository(GroupMember)
    private readonly groupMemberRepository: Repository<GroupMember>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly filesService: FilesService,
    @Inject(forwardRef(() => EventsService))
    private readonly eventsService: EventsService,
    private readonly translation: TranslationService,
    private readonly mediaUpload: MediaUploadService,
  ) {}

  /** Presigned S3 or disk URL for announcement hero images (SYSTEM file rows). */
  private async resolveAnnouncementImageUrl(
    orgId: string,
    imageFileId: string,
  ): Promise<string | null> {
    try {
      const record = await this.filesService.findOneForOrg(imageFileId, orgId);
      if (
        record.relatedEntityType !== FileRelatedEntityType.SYSTEM ||
        !record.mimeType?.startsWith('image/')
      ) {
        return null;
      }
      return await this.mediaUpload.resolveDisplayUrl(record.storagePath, {
        filename: record.originalFilename ?? undefined,
        mimeType: record.mimeType ?? undefined,
      });
    } catch {
      return null;
    }
  }

  private async buildAnnouncementImageUrlMap(
    orgId: string,
    imageFileIds: Array<string | null | undefined>,
  ): Promise<Map<string, string>> {
    const unique = [
      ...new Set(imageFileIds.filter((id): id is string => Boolean(id))),
    ];
    const map = new Map<string, string>();
    await Promise.all(
      unique.map(async (fileId) => {
        const url = await this.resolveAnnouncementImageUrl(orgId, fileId);
        if (url) map.set(fileId, url);
      }),
    );
    return map;
  }

  private withAnnouncementImageUrl<T extends { imageFileId?: string | null }>(
    row: T,
    imageUrlMap: Map<string, string>,
  ): T & { imageUrl: string | null } {
    return {
      ...row,
      imageUrl: row.imageFileId
        ? (imageUrlMap.get(row.imageFileId) ?? null)
        : null,
    };
  }

  private async resolveViewerLanguage(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, preferredLanguage: true },
    });
    return this.translation.resolveViewerLanguage(user?.preferredLanguage);
  }

  private async localizeCopyForViewer<
    T extends { title?: string; body?: string },
  >(rows: T[], viewerId?: string): Promise<T[]> {
    if (!viewerId || rows.length === 0) {
      return rows;
    }

    const viewerLanguage = await this.resolveViewerLanguage(viewerId);
    if (viewerLanguage === DEFAULT_PREFERRED_LANGUAGE) {
      return rows;
    }

    const sourceLanguage = DEFAULT_PREFERRED_LANGUAGE;
    const requests = rows.flatMap((row) => {
      const items: Array<{
        text: string;
        from: typeof sourceLanguage;
        to: typeof viewerLanguage;
      }> = [];
      const title = row.title?.trim() ?? '';
      const body = row.body?.trim() ?? '';
      if (title) {
        items.push({ text: title, from: sourceLanguage, to: viewerLanguage });
      }
      if (body) {
        items.push({ text: body, from: sourceLanguage, to: viewerLanguage });
      }
      return items;
    });

    if (requests.length === 0) {
      return rows;
    }

    const translatedByKey = await this.translation.translateMany(requests);

    return rows.map((row) => {
      const title = row.title ?? '';
      const body = row.body ?? '';
      const titleKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        title.trim(),
      );
      const bodyKey = this.translation.cacheKey(
        sourceLanguage,
        viewerLanguage,
        body.trim(),
      );

      return {
        ...row,
        ...(row.title !== undefined
          ? { title: translatedByKey.get(titleKey) ?? title }
          : {}),
        body: translatedByKey.get(bodyKey) ?? body,
      };
    });
  }

  private async assertImageFileBelongsToOrg(
    orgId: string,
    imageFileId: string | null | undefined,
  ): Promise<void> {
    if (!imageFileId) return;
    const record = await this.filesService.findOneForOrg(imageFileId, orgId);
    if (record.relatedEntityType !== FileRelatedEntityType.SYSTEM) {
      throw new BadRequestException(
        'Announcement images must be uploaded as organization system files',
      );
    }
    if (!record.mimeType?.startsWith('image/')) {
      throw new BadRequestException('Announcement image must be an image file');
    }
  }

  private buildTargetRows(
    announcementId: string,
    targeting: TargetInput,
  ): Partial<AnnouncementTarget>[] {
    const rows: Partial<AnnouncementTarget>[] = [];
    for (const targetId of targeting.userIds ?? []) {
      rows.push({
        announcementId,
        targetType: AnnouncementTargetType.USER,
        targetId,
      });
    }
    for (const targetId of targeting.roleIds ?? []) {
      rows.push({
        announcementId,
        targetType: AnnouncementTargetType.ROLE,
        targetId,
      });
    }
    for (const targetId of targeting.groupIds ?? []) {
      rows.push({
        announcementId,
        targetType: AnnouncementTargetType.GROUP,
        targetId,
      });
    }
    return rows;
  }

  private assertValidTargeting(dto: {
    targetAllUsers?: boolean;
    userIds?: string[];
    roleIds?: string[];
    groupIds?: string[];
  }) {
    if (dto.targetAllUsers) return;
    const hasExplicitTargets =
      (dto.userIds?.length ?? 0) > 0 ||
      (dto.roleIds?.length ?? 0) > 0 ||
      (dto.groupIds?.length ?? 0) > 0;
    if (!hasExplicitTargets) {
      throw new BadRequestException(
        'Provide targetAllUsers=true or at least one of userIds/roleIds/groupIds',
      );
    }
  }

  /**
   * Ensures USER/GROUP target ids actually belong to `orgId` before they are persisted.
   * Roles are a global (non-org-scoped) entity in the current data model, so role ids are
   * not re-validated here.
   */
  private async assertTargetsBelongToOrg(
    orgId: string,
    targeting: Pick<TargetInput, 'userIds' | 'groupIds'>,
  ): Promise<void> {
    const userIds = [...new Set(targeting.userIds ?? [])];
    const groupIds = [...new Set(targeting.groupIds ?? [])];

    if (userIds.length > 0) {
      const count = await this.orgUserRepository.count({
        where: { orgId, userId: In(userIds) },
      });
      if (count !== userIds.length) {
        throw new BadRequestException(
          'One or more target users do not belong to this organization',
        );
      }
    }

    if (groupIds.length > 0) {
      const count = await this.groupRepository.count({
        where: { orgId, id: In(groupIds) },
      });
      if (count !== groupIds.length) {
        throw new BadRequestException(
          'One or more target groups do not belong to this organization',
        );
      }
    }
  }

  async create(dto: CreateAnnouncementDto, user: AuthTokenPayload) {
    this.assertValidTargeting(dto);
    const orgId = user.org_id as string;

    if (!dto.targetAllUsers) {
      await this.assertTargetsBelongToOrg(orgId, {
        userIds: dto.userIds,
        groupIds: dto.groupIds,
      });
    }

    await this.assertImageFileBelongsToOrg(orgId, dto.imageFileId);

    const result = await this.dataSource.transaction(async (manager) => {
      const announcement = manager.create(Announcement, {
        orgId,
        title: dto.title,
        body: dto.body,
        priority: dto.priority ?? AnnouncementPriority.NORMAL,
        targetAllUsers: Boolean(dto.targetAllUsers),
        imageFileId: dto.imageFileId ?? null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        requireAcknowledgement: Boolean(dto.requireAcknowledgement),
        createdBy: user.id ?? null,
        updatedBy: user.id ?? null,
      });
      const saved = await manager.save(Announcement, announcement);

      if (!dto.targetAllUsers) {
        const targetRows = this.buildTargetRows(saved.id, dto);
        if (targetRows.length > 0) {
          await manager.save(
            AnnouncementTarget,
            targetRows.map((row) => manager.create(AnnouncementTarget, row)),
          );
        }
      }

      let linkedEventId: string | null = null;
      if (dto.linkedEvent) {
        const linked = await this.eventsService.createLinkedFromAnnouncement(
          saved.id,
          orgId,
          user.id ?? null,
          {
            targetAllUsers: Boolean(dto.targetAllUsers),
            userIds: dto.userIds,
            roleIds: dto.roleIds,
            groupIds: dto.groupIds,
          },
          dto.linkedEvent,
          manager,
        );
        linkedEventId = linked.id;
      }

      return { id: saved.id, linkedEventId };
    });

    return successResponse(
      { id: result.id, linkedEventId: result.linkedEventId },
      'Announcement created successfully',
    );
  }

  async findAllForAdmin(orgId: string, query: ListAnnouncementsDto) {
    const page = Number(query.page ?? 1) || 1;
    const limit = Number(query.limit ?? 10) || 10;
    const skip = (page - 1) * limit;

    const qb = this.announcementRepository
      .createQueryBuilder('a')
      .leftJoin('a.creator', 'creator')
      .addSelect(['creator.id', 'creator.firstName', 'creator.lastName'])
      .where('a.orgId = :orgId', { orgId })
      .andWhere('a.deletedAt IS NULL');

    if (query.search) {
      qb.andWhere('a.title ILIKE :search', { search: `%${query.search}%` });
    }
    if (query.priority) {
      qb.andWhere('a.priority = :priority', { priority: query.priority });
    }

    qb.orderBy('a.createdAt', 'DESC');

    const total = await qb.getCount();
    const rows = await qb.skip(skip).take(limit).getMany();

    const ids = rows.map((r) => r.id);
    const [reactionCounts, commentCounts] = await Promise.all([
      ids.length
        ? this.reactionRepository
            .createQueryBuilder('r')
            .select('r.announcementId', 'announcementId')
            .addSelect('COUNT(*)', 'count')
            .where('r.announcementId IN (:...ids)', { ids })
            .groupBy('r.announcementId')
            .getRawMany<{ announcementId: string; count: string }>()
        : Promise.resolve([]),
      ids.length
        ? this.commentRepository
            .createQueryBuilder('c')
            .select('c.announcementId', 'announcementId')
            .addSelect('COUNT(*)', 'count')
            .where('c.announcementId IN (:...ids)', { ids })
            .andWhere('c.deletedAt IS NULL')
            .groupBy('c.announcementId')
            .getRawMany<{ announcementId: string; count: string }>()
        : Promise.resolve([]),
    ]);
    const reactionCountMap = new Map(
      reactionCounts.map((r) => [r.announcementId, Number(r.count)]),
    );
    const commentCountMap = new Map(
      commentCounts.map((r) => [r.announcementId, Number(r.count)]),
    );

    const data = rows.map((row) => ({
      ...row,
      reactionCount: reactionCountMap.get(row.id) ?? 0,
      commentCount: commentCountMap.get(row.id) ?? 0,
    }));

    const imageUrlMap = await this.buildAnnouncementImageUrlMap(
      orgId,
      data.map((row) => row.imageFileId),
    );
    const rowsWithImageUrls = data.map((row) =>
      this.withAnnouncementImageUrl(row, imageUrlMap),
    );

    return successResponse({
      rows: rowsWithImageUrls,
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    });
  }

  private async loadAnnouncementOrThrow(id: string, orgId?: string) {
    const qb = this.announcementRepository
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.targets', 'target')
      .where('a.id = :id', { id })
      .andWhere('a.deletedAt IS NULL');
    if (orgId) {
      qb.andWhere('a.orgId = :orgId', { orgId });
    }
    const announcement = await qb.getOne();
    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }
    return announcement;
  }

  async findOneForAdmin(id: string, orgId: string) {
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);

    const [reactionBreakdown, commentCount, targetedUserIds] =
      await Promise.all([
        this.reactionRepository
          .createQueryBuilder('r')
          .select('r.emoji', 'emoji')
          .addSelect('COUNT(*)', 'count')
          .where('r.announcementId = :id', { id })
          .groupBy('r.emoji')
          .getRawMany<{ emoji: string; count: string }>(),
        this.commentRepository.count({
          where: { announcementId: id, deletedAt: IsNull() },
        }),
        this.resolveTargetedUserIds(
          orgId,
          announcement.targetAllUsers,
          announcement.targets ?? [],
        ),
      ]);

    const openedCount = targetedUserIds.length
      ? announcement.requireAcknowledgement
        ? await this.readRepository.count({
            where: {
              announcementId: id,
              userId: In(targetedUserIds),
              acknowledgedAt: Not(IsNull()),
            },
          })
        : await this.readRepository.count({
            where: { announcementId: id, userId: In(targetedUserIds) },
          })
      : 0;

    const imageUrl = announcement.imageFileId
      ? await this.resolveAnnouncementImageUrl(orgId, announcement.imageFileId)
      : null;

    return successResponse({
      ...announcement,
      imageUrl,
      reactionBreakdown: reactionBreakdown.map((r) => ({
        emoji: r.emoji,
        count: Number(r.count),
      })),
      commentCount,
      targetedCount: targetedUserIds.length,
      openedCount,
      pendingCount: targetedUserIds.length - openedCount,
    });
  }

  async update(
    id: string,
    orgId: string,
    dto: UpdateAnnouncementDto,
    user: AuthTokenPayload,
  ) {
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);

    const hasUserIds = dto.userIds !== undefined;
    const hasRoleIds = dto.roleIds !== undefined;
    const hasGroupIds = dto.groupIds !== undefined;
    const isRetargeting =
      dto.targetAllUsers !== undefined ||
      hasUserIds ||
      hasRoleIds ||
      hasGroupIds;

    const finalTargetAllUsers =
      dto.targetAllUsers ?? announcement.targetAllUsers;

    const existingTargets = announcement.targets ?? [];
    const existingUserIds = existingTargets
      .filter((t) => t.targetType === AnnouncementTargetType.USER)
      .map((t) => t.targetId);
    const existingRoleIds = existingTargets
      .filter((t) => t.targetType === AnnouncementTargetType.ROLE)
      .map((t) => t.targetId);
    const existingGroupIds = existingTargets
      .filter((t) => t.targetType === AnnouncementTargetType.GROUP)
      .map((t) => t.targetId);

    // Omitted target collections are merged with (i.e. left untouched from) the
    // existing audience — a partial PATCH must not silently drop recipients that
    // weren't mentioned in the request.
    const mergedUserIds = hasUserIds ? (dto.userIds ?? []) : existingUserIds;
    const mergedRoleIds = hasRoleIds ? (dto.roleIds ?? []) : existingRoleIds;
    const mergedGroupIds = hasGroupIds
      ? (dto.groupIds ?? [])
      : existingGroupIds;

    if (isRetargeting && !finalTargetAllUsers) {
      this.assertValidTargeting({
        targetAllUsers: false,
        userIds: mergedUserIds,
        roleIds: mergedRoleIds,
        groupIds: mergedGroupIds,
      });
    }

    if (!finalTargetAllUsers && (hasUserIds || hasGroupIds)) {
      await this.assertTargetsBelongToOrg(orgId, {
        userIds: hasUserIds ? dto.userIds : undefined,
        groupIds: hasGroupIds ? dto.groupIds : undefined,
      });
    }

    if (dto.imageFileId !== undefined) {
      await this.assertImageFileBelongsToOrg(orgId, dto.imageFileId);
    }

    await this.dataSource.transaction(async (manager) => {
      const { userIds, roleIds, groupIds, expiresAt, ...fields } = dto;
      await manager.update(Announcement, id, {
        ...fields,
        ...(expiresAt !== undefined
          ? { expiresAt: expiresAt ? new Date(expiresAt) : null }
          : {}),
        updatedBy: user.id ?? null,
      });

      if (!isRetargeting) return;

      if (finalTargetAllUsers) {
        await manager.delete(AnnouncementTarget, { announcementId: id });
        return;
      }

      // Only replace the target-type collections explicitly present in the
      // request; leave the rest of the existing audience untouched.
      const typesToReplace: AnnouncementTargetType[] = [];
      if (hasUserIds) typesToReplace.push(AnnouncementTargetType.USER);
      if (hasRoleIds) typesToReplace.push(AnnouncementTargetType.ROLE);
      if (hasGroupIds) typesToReplace.push(AnnouncementTargetType.GROUP);

      if (typesToReplace.length > 0) {
        await manager.delete(AnnouncementTarget, {
          announcementId: id,
          targetType: In(typesToReplace),
        });
      }

      const targetRows = this.buildTargetRows(id, {
        userIds: hasUserIds ? userIds : undefined,
        roleIds: hasRoleIds ? roleIds : undefined,
        groupIds: hasGroupIds ? groupIds : undefined,
      });
      if (targetRows.length > 0) {
        await manager.save(
          AnnouncementTarget,
          targetRows.map((row) => manager.create(AnnouncementTarget, row)),
        );
      }
    });

    return successResponse({ id }, 'Announcement updated successfully');
  }

  async remove(id: string, orgId: string) {
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);
    await this.announcementRepository.softDelete(announcement.id);
    return successResponse({ id }, 'Announcement deleted successfully');
  }

  /** Resolves USER/ROLE/GROUP targets (or org-wide) into a concrete list of user ids. */
  private async resolveTargetedUserIds(
    orgId: string,
    targetAllUsers: boolean,
    targets: AnnouncementTarget[],
  ): Promise<string[]> {
    if (targetAllUsers) {
      const rows = await this.orgUserRepository
        .createQueryBuilder('ou')
        .innerJoin('ou.user', 'u')
        .select('u.id', 'id')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('u.deletedAt IS NULL')
        .getRawMany<{ id: string }>();
      return rows.map((r) => r.id);
    }

    const userIds = targets
      .filter((t) => t.targetType === AnnouncementTargetType.USER)
      .map((t) => t.targetId);
    const roleIds = targets
      .filter((t) => t.targetType === AnnouncementTargetType.ROLE)
      .map((t) => t.targetId);
    const groupIds = targets
      .filter((t) => t.targetType === AnnouncementTargetType.GROUP)
      .map((t) => t.targetId);

    const result = new Set<string>();

    if (userIds.length > 0) {
      const rows = await this.orgUserRepository
        .createQueryBuilder('ou')
        .select('ou.userId', 'id')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('ou.userId IN (:...userIds)', { userIds })
        .getRawMany<{ id: string }>();
      rows.forEach((r) => result.add(r.id));
    }

    if (roleIds.length > 0) {
      const rows = await this.orgUserRepository
        .createQueryBuilder('ou')
        .innerJoin('ou.user', 'u')
        .select('u.id', 'id')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('u.roleId IN (:...roleIds)', { roleIds })
        .andWhere('u.deletedAt IS NULL')
        .getRawMany<{ id: string }>();
      rows.forEach((r) => result.add(r.id));
    }

    if (groupIds.length > 0) {
      const rows = await this.groupMemberRepository
        .createQueryBuilder('gm')
        .innerJoin('gm.group', 'g')
        .select('gm.userId', 'id')
        .where('g.orgId = :orgId', { orgId })
        .andWhere('gm.groupId IN (:...groupIds)', { groupIds })
        .getRawMany<{ id: string }>();
      rows.forEach((r) => result.add(r.id));
    }

    return [...result];
  }

  async getViewerLists(id: string, orgId: string) {
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);
    const targetedUserIds = await this.resolveTargetedUserIds(
      orgId,
      announcement.targetAllUsers,
      announcement.targets ?? [],
    );

    const reads = targetedUserIds.length
      ? await this.readRepository.find({
          where: { announcementId: id, userId: In(targetedUserIds) },
        })
      : [];
    const { opened, pending } = computeViewerListsFromReads(
      targetedUserIds,
      reads.map((r) => ({
        userId: r.userId,
        openedAt: r.openedAt,
        acknowledgedAt: r.acknowledgedAt,
      })),
      announcement.requireAcknowledgement,
    );

    const users = targetedUserIds.length
      ? await this.userRepository.find({
          where: { id: In(targetedUserIds) },
          select: ['id', 'firstName', 'lastName', 'email'],
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const openedAtMap = new Map(reads.map((r) => [r.userId, r.openedAt]));
    const acknowledgedAtMap = new Map(
      reads.map((r) => [r.userId, r.acknowledgedAt]),
    );

    return successResponse({
      requireAcknowledgement: announcement.requireAcknowledgement,
      opened: opened.map((userId) => ({
        ...userMap.get(userId),
        openedAt: openedAtMap.get(userId) ?? null,
        acknowledgedAt: acknowledgedAtMap.get(userId) ?? null,
      })),
      pending: pending.map((userId) => userMap.get(userId)),
    });
  }

  /** Admin/Superadmin named reactor list. End-user feed stays counts-only. */
  async getReactionLists(id: string, orgId: string) {
    await this.loadAnnouncementOrThrow(id, orgId);

    const reactions = await this.reactionRepository.find({
      where: { announcementId: id },
      order: { updatedAt: 'DESC' },
    });

    const userIds = [...new Set(reactions.map((r) => r.userId))];
    const users = userIds.length
      ? await this.userRepository.find({
          where: { id: In(userIds) },
          select: ['id', 'firstName', 'lastName', 'email'],
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    const groups = new Map<
      string,
      {
        emoji: string;
        users: Array<{
          id: string;
          firstName: string;
          lastName: string;
          email: string;
          reactedAt: Date;
        }>;
      }
    >();

    for (const reaction of reactions) {
      const user = userMap.get(reaction.userId);
      if (!user) continue;
      const group = groups.get(reaction.emoji) ?? {
        emoji: reaction.emoji,
        users: [],
      };
      group.users.push({
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        reactedAt: reaction.updatedAt ?? reaction.createdAt,
      });
      groups.set(reaction.emoji, group);
    }

    return successResponse({
      groups: [...groups.values()].map((group) => ({
        ...group,
        count: group.users.length,
      })),
    });
  }

  private async loadEngagementData(id: string, orgId: string) {
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);
    const targetedUserIds = await this.resolveTargetedUserIds(
      orgId,
      announcement.targetAllUsers,
      announcement.targets ?? [],
    );

    const [reads, reactions] = await Promise.all([
      targetedUserIds.length
        ? this.readRepository.find({
            where: { announcementId: id, userId: In(targetedUserIds) },
          })
        : Promise.resolve([]),
      this.reactionRepository.find({
        where: { announcementId: id },
        select: ['userId', 'emoji'],
      }),
    ]);

    const targetedSet = new Set(targetedUserIds);
    const reactionsByUserId = new Map<string, string>();
    for (const reaction of reactions) {
      if (targetedSet.has(reaction.userId)) {
        reactionsByUserId.set(reaction.userId, reaction.emoji);
      }
    }

    const buckets = announcement.requireAcknowledgement
      ? computeEngagementBucketsFromReads(
          targetedUserIds,
          reads.map((read) => ({
            userId: read.userId,
            openedAt: read.openedAt,
            acknowledgedAt: read.acknowledgedAt,
          })),
          reactionsByUserId,
          true,
        )
      : computeEngagementBuckets(
          targetedUserIds,
          reads.map((read) => read.userId),
          reactionsByUserId,
        );
    const openedAtMap = new Map(
      reads.map((read) => [read.userId, read.openedAt]),
    );

    return {
      announcementId: id,
      requireAcknowledgement: announcement.requireAcknowledgement,
      targetedUserIds,
      buckets,
      openedAtMap,
    };
  }

  private async mapUserIdsToViewerDtos(
    userIds: string[],
    openedAtMap: Map<string, Date>,
  ) {
    if (!userIds.length) return [];

    const users = await this.userRepository.find({
      where: { id: In(userIds) },
      select: ['id', 'firstName', 'lastName', 'email'],
    });
    const userMap = new Map(users.map((user) => [user.id, user]));

    return userIds
      .map((userId) => {
        const user = userMap.get(userId);
        if (!user) return null;
        const openedAt = openedAtMap.get(userId);
        return {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          ...(openedAt ? { openedAt } : {}),
        };
      })
      .filter(Boolean);
  }

  async getEngagement(id: string, orgId: string) {
    const { announcementId, targetedUserIds, buckets, openedAtMap } =
      await this.loadEngagementData(id, orgId);

    const reactionEntries = [...buckets.reactions.entries()].sort(
      (a, b) => b[1].length - a[1].length,
    );

    const [notOpened, noResponse, reactions] = await Promise.all([
      this.mapUserIdsToViewerDtos(buckets.notOpened, openedAtMap),
      this.mapUserIdsToViewerDtos(buckets.noResponse, openedAtMap),
      Promise.all(
        reactionEntries.map(async ([emoji, userIds]) => ({
          emoji,
          count: userIds.length,
          users: await this.mapUserIdsToViewerDtos(userIds, openedAtMap),
        })),
      ),
    ]);

    return successResponse({
      announcementId,
      targetedCount: targetedUserIds.length,
      notOpened,
      noResponse,
      reactions,
    });
  }

  async getDashboardSummary(orgId: string, limit = 5) {
    const now = new Date();
    const rows = await this.announcementRepository
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.targets', 'target')
      .where('a.orgId = :orgId', { orgId })
      .andWhere('a.deletedAt IS NULL')
      .andWhere('(a.expiresAt IS NULL OR a.expiresAt > :now)', { now })
      .orderBy('a.createdAt', 'DESC')
      .take(limit)
      .getMany();

    const ids = rows.map((row) => row.id);
    const [reads, reactions] = await Promise.all([
      ids.length
        ? this.readRepository.find({
            where: { announcementId: In(ids) },
          })
        : Promise.resolve([]),
      ids.length
        ? this.reactionRepository.find({
            where: { announcementId: In(ids) },
            select: ['announcementId', 'userId', 'emoji'],
          })
        : Promise.resolve([]),
    ]);

    const readsByAnnouncement = new Map<string, typeof reads>();
    for (const read of reads) {
      const bucket = readsByAnnouncement.get(read.announcementId) ?? [];
      bucket.push(read);
      readsByAnnouncement.set(read.announcementId, bucket);
    }

    const reactionsByAnnouncement = new Map<string, Map<string, string>>();
    for (const reaction of reactions) {
      const bucket =
        reactionsByAnnouncement.get(reaction.announcementId) ??
        new Map<string, string>();
      bucket.set(reaction.userId, reaction.emoji);
      reactionsByAnnouncement.set(reaction.announcementId, bucket);
    }

    const summaryRows = await Promise.all(
      rows.map(async (row) => {
        const targetedUserIds = await this.resolveTargetedUserIds(
          orgId,
          row.targetAllUsers,
          row.targets ?? [],
        );
        const targetedSet = new Set(targetedUserIds);
        const announcementReads = (
          readsByAnnouncement.get(row.id) ?? []
        ).filter((read) => targetedSet.has(read.userId));
        const reactionMap = reactionsByAnnouncement.get(row.id) ?? new Map();
        const targetedReactions = new Map<string, string>();
        for (const [userId, emoji] of reactionMap.entries()) {
          if (targetedSet.has(userId)) {
            targetedReactions.set(userId, emoji);
          }
        }

        const buckets = computeEngagementBuckets(
          targetedUserIds,
          announcementReads.map((read) => read.userId),
          targetedReactions,
        );
        const counts = engagementCountsFromBuckets(targetedUserIds, buckets);

        return {
          id: row.id,
          title: row.title,
          priority: row.priority,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
          targetedCount: counts.targetedCount,
          notOpenedCount: counts.notOpenedCount,
          noResponseCount: counts.noResponseCount,
          reactionBreakdown: counts.reactionBreakdown,
        };
      }),
    );

    return successResponse({ rows: summaryRows });
  }

  async listForMe(user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    const userId = user.id as string;
    const roleId = user.role_id as string;
    const groupIds = await this.getUserGroupIds(userId, orgId);

    const qb = this.announcementRepository
      .createQueryBuilder('a')
      .where('a.orgId = :orgId', { orgId })
      .andWhere('a.deletedAt IS NULL')
      .andWhere('(a.expiresAt IS NULL OR a.expiresAt > :now)', {
        now: new Date(),
      })
      .andWhere(
        `(a.targetAllUsers = true
          OR EXISTS (
            SELECT 1 FROM announcement_targets t
            WHERE t.announcement_id = a.id
              AND t.target_type = 'USER' AND t.target_id = :userId
          )
          OR EXISTS (
            SELECT 1 FROM announcement_targets t
            WHERE t.announcement_id = a.id
              AND t.target_type = 'ROLE' AND t.target_id = :roleId
          )
          ${
            groupIds.length > 0
              ? `OR EXISTS (
                  SELECT 1 FROM announcement_targets t
                  WHERE t.announcement_id = a.id
                    AND t.target_type = 'GROUP' AND t.target_id IN (:...groupIds)
                )`
              : ''
          }
        )`,
        { userId, roleId, groupIds: groupIds.length > 0 ? groupIds : [''] },
      );

    const announcements = await qb.getMany();
    const ids = announcements.map((a) => a.id);

    const [myReactions, myReads, reactionBreakdownRows, commentCountRows] =
      await Promise.all([
        ids.length
          ? this.reactionRepository.find({
              where: { announcementId: In(ids), userId },
            })
          : Promise.resolve([]),
        ids.length
          ? this.readRepository.find({
              where: { announcementId: In(ids), userId },
            })
          : Promise.resolve([]),
        ids.length
          ? this.reactionRepository
              .createQueryBuilder('r')
              .select('r.announcementId', 'announcementId')
              .addSelect('r.emoji', 'emoji')
              .addSelect('COUNT(*)', 'count')
              .where('r.announcementId IN (:...ids)', { ids })
              .groupBy('r.announcementId')
              .addGroupBy('r.emoji')
              .getRawMany<{
                announcementId: string;
                emoji: string;
                count: string;
              }>()
          : Promise.resolve([]),
        ids.length
          ? this.commentRepository
              .createQueryBuilder('c')
              .select('c.announcementId', 'announcementId')
              .addSelect('COUNT(*)', 'count')
              .where('c.announcementId IN (:...ids)', { ids })
              .andWhere('c.deletedAt IS NULL')
              .groupBy('c.announcementId')
              .getRawMany<{ announcementId: string; count: string }>()
          : Promise.resolve([]),
      ]);
    const reactionMap = new Map(
      myReactions.map((r) => [r.announcementId, r.emoji]),
    );
    const readMap = new Map(
      myReads.map((r) => [
        r.announcementId,
        { openedAt: r.openedAt, acknowledgedAt: r.acknowledgedAt },
      ]),
    );
    const commentCountMap = new Map(
      commentCountRows.map((r) => [r.announcementId, Number(r.count)]),
    );
    const breakdownByAnnouncement = new Map<
      string,
      { emoji: string; count: number }[]
    >();
    for (const row of reactionBreakdownRows) {
      const list = breakdownByAnnouncement.get(row.announcementId) ?? [];
      list.push({ emoji: row.emoji, count: Number(row.count) });
      breakdownByAnnouncement.set(row.announcementId, list);
    }

    const rows = announcements
      .map((a) => ({
        id: a.id,
        orgId: a.orgId,
        title: a.title,
        body: a.body,
        priority: a.priority,
        targetAllUsers: a.targetAllUsers,
        imageFileId: a.imageFileId,
        expiresAt: a.expiresAt,
        requireAcknowledgement: a.requireAcknowledgement,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        myReaction: reactionMap.get(a.id) ?? null,
        openedAt: readMap.get(a.id)?.openedAt ?? null,
        acknowledgedAt: readMap.get(a.id)?.acknowledgedAt ?? null,
        reactionBreakdown: breakdownByAnnouncement.get(a.id) ?? [],
        commentCount: commentCountMap.get(a.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          comparePriorityDesc(a.priority, b.priority) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );

    const imageUrlMap = await this.buildAnnouncementImageUrlMap(
      orgId,
      rows.map((row) => row.imageFileId),
    );
    const rowsWithImageUrls = rows.map((row) =>
      this.withAnnouncementImageUrl(row, imageUrlMap),
    );

    const localized = await this.localizeCopyForViewer(
      rowsWithImageUrls,
      userId,
    );
    return successResponse(localized);
  }

  async listPendingAcknowledgementsForMe(user: AuthTokenPayload) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can list pending announcement acknowledgements',
      );
    }

    const response = await this.listForMe(user);
    const rows = (response.data ?? []) as Array<{
      id: string;
      title: string;
      body: string;
      priority: AnnouncementPriority;
      imageFileId?: string | null;
      createdAt: Date;
      requireAcknowledgement: boolean;
      acknowledgedAt?: Date | null;
    }>;

    const pending = rows.filter(
      (row) => row.requireAcknowledgement && !row.acknowledgedAt,
    );

    const payload = pending.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      priority: row.priority,
      imageFileId: row.imageFileId ?? null,
      createdAt: row.createdAt,
    }));

    return successResponse(
      payload,
      payload.length > 0
        ? 'Pending acknowledgements retrieved successfully'
        : 'No announcements require acknowledgement',
    );
  }

  private assertAnnouncementIsActive(announcement: Announcement) {
    if (
      announcement.expiresAt &&
      announcement.expiresAt.getTime() <= Date.now()
    ) {
      throw new BadRequestException('This announcement has expired');
    }
  }

  async acknowledge(id: string, user: AuthTokenPayload) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can acknowledge announcements',
      );
    }

    const announcement = await this.loadAnnouncementOrThrow(id, user.org_id);
    if (!announcement.requireAcknowledgement) {
      throw new BadRequestException(
        'This announcement does not require acknowledgement',
      );
    }
    this.assertAnnouncementIsActive(announcement);
    await this.assertUserCanAccessAnnouncement(
      announcement,
      user.id as string,
      user.role_id as string,
    );

    const userId = user.id as string;
    const now = new Date();
    await this.readRepository
      .createQueryBuilder()
      .insert()
      .into(AnnouncementRead)
      .values({
        announcementId: id,
        userId,
        openedAt: now,
        acknowledgedAt: now,
      })
      .orUpdate(
        ['acknowledged_at', 'opened_at'],
        ['announcement_id', 'user_id'],
      )
      .execute();

    return successResponse({ id }, 'Announcement acknowledged');
  }

  /** Group memberships scoped to `orgId` — a user's membership in another org's group must not leak in. */
  private async getUserGroupIds(
    userId: string,
    orgId: string,
  ): Promise<string[]> {
    const rows = await this.groupMemberRepository
      .createQueryBuilder('gm')
      .innerJoin('gm.group', 'g')
      .select('gm.groupId', 'groupId')
      .where('gm.userId = :userId', { userId })
      .andWhere('g.orgId = :orgId', { orgId })
      .getRawMany<{ groupId: string }>();
    return rows.map((r) => r.groupId);
  }

  private async assertUserCanAccessAnnouncement(
    announcement: Announcement,
    userId: string,
    roleId: string,
  ) {
    const groupIds = await this.getUserGroupIds(userId, announcement.orgId);
    const targeted = isUserTargetedByAnnouncement(
      announcement.targetAllUsers,
      announcement.targets ?? [],
      { userId, roleId, groupIds },
    );
    if (!targeted) {
      throw new ForbiddenException('This announcement is not addressed to you');
    }
  }

  async react(
    id: string,
    user: AuthTokenPayload,
    emoji: AnnouncementReactionEmoji,
  ) {
    const announcement = await this.loadAnnouncementOrThrow(id, user.org_id);
    await this.assertUserCanAccessAnnouncement(
      announcement,
      user.id as string,
      user.role_id as string,
    );

    const userId = user.id as string;
    // Upsert via ON CONFLICT so two concurrent taps (e.g. a retried request) race
    // safely on the (announcement_id, user_id) primary key instead of one of them
    // hitting a unique-violation 500.
    await this.reactionRepository
      .createQueryBuilder()
      .insert()
      .into(AnnouncementReaction)
      .values({ announcementId: id, userId, emoji })
      .orUpdate(['emoji', 'updated_at'], ['announcement_id', 'user_id'])
      .execute();

    return successResponse({ id, emoji }, 'Reaction saved');
  }

  async removeReaction(id: string, user: AuthTokenPayload) {
    await this.reactionRepository.delete({
      announcementId: id,
      userId: user.id as string,
    });
    return successResponse({ id }, 'Reaction removed');
  }

  async markOpened(id: string, user: AuthTokenPayload) {
    const announcement = await this.loadAnnouncementOrThrow(id, user.org_id);
    await this.assertUserCanAccessAnnouncement(
      announcement,
      user.id as string,
      user.role_id as string,
    );

    const userId = user.id as string;
    // First-open-wins: ON CONFLICT DO NOTHING makes concurrent duplicate "opened"
    // requests idempotent and preserves the original opened_at instead of racing
    // on the (announcement_id, user_id) primary key.
    await this.readRepository
      .createQueryBuilder()
      .insert()
      .into(AnnouncementRead)
      .values({ announcementId: id, userId, openedAt: new Date() })
      .orIgnore()
      .execute();

    return successResponse({ id }, 'Announcement marked as opened');
  }

  async listComments(id: string, user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);
    const isAdmin = user.role === Roles.ADMIN || user.role === Roles.SUPERADMIN;
    if (!isAdmin) {
      await this.assertUserCanAccessAnnouncement(
        announcement,
        user.id as string,
        user.role_id as string,
      );
    }
    const comments = await this.commentRepository.find({
      where: { announcementId: id, deletedAt: IsNull() },
      relations: isAdmin ? ['author'] : [],
      order: { createdAt: 'ASC' },
    });
    const localized = await this.localizeCopyForViewer(comments, user.id);
    if (isAdmin) {
      return successResponse(localized);
    }
    // End users see comment copy only — no author ids or names.
    return successResponse(
      localized.map((comment) => ({
        id: comment.id,
        announcementId: comment.announcementId,
        body: comment.body,
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
      })),
    );
  }

  async addComment(
    id: string,
    orgId: string,
    user: AuthTokenPayload,
    dto: AddAnnouncementCommentDto,
  ) {
    await this.loadAnnouncementOrThrow(id, orgId);
    const comment = await this.commentRepository.save(
      this.commentRepository.create({
        announcementId: id,
        authorId: user.id ?? null,
        body: dto.body,
      }),
    );
    return successResponse(comment, 'Comment added');
  }

  /**
   * Authorized image download for targeted users / admins.
   * Announcement images are SYSTEM files linked by imageFileId.
   */
  async findImageFileForDownload(
    id: string,
    user: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = user.org_id as string;
    const announcement = await this.loadAnnouncementOrThrow(id, orgId);

    if (
      announcement.expiresAt &&
      announcement.expiresAt.getTime() <= Date.now()
    ) {
      // Admins may still open expired images from the admin detail view.
      const roleSlug = String(user.role ?? '').toUpperCase();
      const isAdmin =
        roleSlug === 'ADMIN' ||
        roleSlug === 'SUPERADMIN' ||
        Boolean(user.is_seeded_superadmin);
      if (!isAdmin) {
        throw new NotFoundException('Announcement image not found');
      }
    }

    await this.assertUserCanAccessAnnouncement(
      announcement,
      user.id as string,
      user.role_id as string,
    ).catch((err) => {
      // Admins with announcement view permission can still open images for
      // announcements they created even if they are not in the target audience.
      const roleSlug = String(user.role ?? '').toUpperCase();
      const isAdmin =
        roleSlug === 'ADMIN' ||
        roleSlug === 'SUPERADMIN' ||
        Boolean(user.is_seeded_superadmin);
      if (!isAdmin) throw err;
    });

    if (!announcement.imageFileId) {
      throw new NotFoundException('Announcement image not found');
    }

    const record = await this.filesService.findOneForOrg(
      announcement.imageFileId,
      orgId,
    );
    if (
      record.relatedEntityType !== FileRelatedEntityType.SYSTEM ||
      !record.mimeType?.startsWith('image/')
    ) {
      throw new NotFoundException('Announcement image not found');
    }
    return record;
  }
}
