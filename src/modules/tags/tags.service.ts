import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { CommonPaginationOptionType } from '@common/types';
import { successResponse } from '@common/utils';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import { CreateTagDto } from './dto/create-tag.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { TagAssignment } from './entities/tag-assignment.entity';
import { TagSubjectType } from './entities/tag-subject-type.enum';
import { Tag } from './entities/tag.entity';
import { TagRole } from './entities/tag-role.entity';

export type TagWithRoleIds = Tag & { roleIds: string[] };

@Injectable()
export class TagsService {
  constructor(
    @InjectRepository(Tag)
    private readonly tagRepo: Repository<Tag>,
    @InjectRepository(TagRole)
    private readonly tagRoleRepo: Repository<TagRole>,
    @InjectRepository(TagAssignment)
    private readonly assignmentRepo: Repository<TagAssignment>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepo: Repository<OrgUser>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(CareCoordinator)
    private readonly ccRepo: Repository<CareCoordinator>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
  ) {}

  async list(
    orgId: string,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
        all?: boolean;
      };
    },
  ) {
    const {
      options: {
        page = 1,
        limit = 10,
        search = '',
        sortColumn: sortColFromOpts = 'createdAt',
        sortOrder: sortOrdFromOpts = 'DESC',
        all = false,
      } = {},
    } = params;

    const pageNum = Number(page);
    const limitNum = Number(limit);

    const roleFilterIds = this.resolveRoleFilterIds(params);

    const qb = this.tagRepo
      .createQueryBuilder('tag')
      .where('tag.org_id = :orgId', { orgId })
      .andWhere('tag.is_active = :isActive', { isActive: true });

    if (roleFilterIds.length > 0) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM tag_roles tr
          WHERE tr.tag_id = tag.id
            AND tr.org_id = :orgId
            AND tr.role_id IN (:...roleFilterIds)
        )`,
        { roleFilterIds },
      );
    }

    if (search) {
      qb.andWhere('tag.label ILIKE :search', { search: `%${search}%` });
    }

    const validSortColumns: Record<string, string> = {
      label: 'tag.label',
      createdAt: 'tag.created_at',
      updatedAt: 'tag.updated_at',
      expirationDays: 'tag.expiration_days',
    };
    const sortColumnKey =
      sortColFromOpts && String(sortColFromOpts).trim() !== ''
        ? String(sortColFromOpts).trim()
        : 'createdAt';
    const sortOrderUpper = String(sortOrdFromOpts || 'DESC').toUpperCase();
    const order = sortOrderUpper === 'ASC' ? 'ASC' : 'DESC';
    const orderColumn = validSortColumns[sortColumnKey] ?? 'tag.created_at';
    qb.orderBy(orderColumn, order);

    if (all) {
      const items = await qb.getMany();
      const withRoles = await this.attachRoleIdsToTags(orgId, items);
      return successResponse(withRoles, 'Tags fetched');
    }

    const skip = (pageNum - 1) * limitNum;
    const [rows, total] = await qb.skip(skip).take(limitNum).getManyAndCount();
    const rowsWithRoles = await this.attachRoleIdsToTags(orgId, rows);

    return successResponse(
      {
        rows: rowsWithRoles,
        total,
        page: pageNum,
        limit: limitNum,
        hasMore: skip + rows.length < total,
      },
      'Tags fetched',
    );
  }

  async create(orgId: string, dto: CreateTagDto) {
    const label = dto.label.trim();
    const expirationDays =
      dto.expirationDays === undefined || dto.expirationDays === null
        ? null
        : dto.expirationDays;

    const existing = await this.tagRepo.findOne({
      where: { orgId, label },
      withDeleted: true,
    });
    if (existing && !existing.deletedAt) {
      throw new ConflictException(`Tag "${label}" already exists`);
    }
    if (existing?.deletedAt) {
      existing.expirationDays = expirationDays;
      existing.isActive = true;
      await this.tagRepo.recover(existing);
      const saved = await this.tagRepo.save(existing);
      await this.syncTagRoles(orgId, saved.id, dto.roleIds);
      const [withRoles] = await this.attachRoleIdsToTags(orgId, [saved]);
      return successResponse(withRoles, 'Tag created');
    }

    const tag = this.tagRepo.create({
      orgId,
      label,
      expirationDays,
      isActive: true,
    });
    const saved = await this.tagRepo.save(tag);
    await this.syncTagRoles(orgId, saved.id, dto.roleIds);
    const [withRoles] = await this.attachRoleIdsToTags(orgId, [saved]);
    return successResponse(withRoles, 'Tag created');
  }

  async getOne(orgId: string, id: string) {
    const tag = await this.tagRepo.findOne({ where: { id, orgId } });
    if (!tag) throw new NotFoundException('Tag not found');
    const [withRoles] = await this.attachRoleIdsToTags(orgId, [tag]);
    return successResponse(withRoles, 'Tag fetched');
  }

  async previewExpirationChange(
    orgId: string,
    tagId: string,
    newExpirationDays: number | null,
  ) {
    const tag = await this.tagRepo.findOne({ where: { id: tagId, orgId } });
    if (!tag) throw new NotFoundException('Tag not found');

    const oldDays = tag.expirationDays;
    const isShortening = this.isShorteningExpiration(
      oldDays,
      newExpirationDays,
    );
    const changeAt = new Date();
    const assignments = await this.getActiveAssignmentsForTag(orgId, tagId);
    const wouldRemoveCount = this.countAssignmentsToRemoveOnExpirationChange(
      assignments,
      oldDays,
      newExpirationDays,
      changeAt,
    );

    return successResponse(
      {
        isShortening,
        wouldRemoveCount,
        assignmentsAffected: assignments.length,
        currentExpirationDays: oldDays,
        newExpirationDays,
      },
      'Expiration change preview',
    );
  }

  async update(orgId: string, id: string, dto: UpdateTagDto) {
    const tag = await this.tagRepo.findOne({ where: { id, orgId } });
    if (!tag) throw new NotFoundException('Tag not found');
    const previousExpirationDays = tag.expirationDays;

    if (dto.label !== undefined) {
      const label = dto.label.trim();
      const dup = await this.tagRepo.findOne({
        where: { orgId, label },
        withDeleted: true,
      });
      if (dup && dup.id !== id && !dup.deletedAt) {
        throw new ConflictException(`Tag "${label}" already exists`);
      }
      tag.label = label;
    }
    if (dto.expirationDays !== undefined) {
      tag.expirationDays =
        dto.expirationDays === null ? null : dto.expirationDays;
    }
    const saved = await this.tagRepo.save(tag);

    let expirationRecalc: { updated: number; removed: number } | null = null;
    if (
      dto.expirationDays !== undefined &&
      previousExpirationDays !== saved.expirationDays
    ) {
      expirationRecalc = await this.recalculateAssignmentExpirationsForTag(
        orgId,
        saved,
        previousExpirationDays,
        new Date(),
      );
    }

    if (dto.roleIds !== undefined) {
      await this.syncTagRoles(orgId, id, dto.roleIds);
    }
    const [withRoles] = await this.attachRoleIdsToTags(orgId, [saved]);
    return successResponse(
      {
        ...withRoles,
        expirationRecalc,
      },
      'Tag updated',
    );
  }

  async remove(orgId: string, id: string) {
    const tag = await this.tagRepo.findOne({ where: { id, orgId } });
    if (!tag) throw new NotFoundException('Tag not found');
    await this.tagRoleRepo.delete({ orgId, tagId: id });
    await this.assignmentRepo.softDelete({ tagId: id });
    await this.tagRepo.softRemove(tag);
    return successResponse({ id }, 'Tag deleted');
  }

  private async assertSubjectInOrg(
    orgId: string,
    subjectType: TagSubjectType,
    subjectId: string,
  ): Promise<void> {
    switch (subjectType) {
      case TagSubjectType.USER: {
        const ou = await this.orgUserRepo.findOne({
          where: { orgId, userId: subjectId },
        });
        if (!ou) {
          throw new ForbiddenException('User is not in this organization');
        }
        return;
      }
      case TagSubjectType.ROLE: {
        const role = await this.roleRepo.findOne({ where: { id: subjectId } });
        if (!role) throw new NotFoundException('Role not found');
        return;
      }
      case TagSubjectType.CARE_COORDINATOR: {
        const cc = await this.ccRepo.findOne({
          where: { id: subjectId, orgId },
        });
        if (!cc) throw new NotFoundException('Care coordinator not found');
        return;
      }
      case TagSubjectType.PATIENT: {
        const p = await this.patientRepo.findOne({
          where: { id: subjectId, orgId },
        });
        if (!p) throw new NotFoundException('Client not found');
        return;
      }
      default:
        throw new ForbiddenException('Invalid subject type');
    }
  }

  async getAssignments(
    orgId: string,
    subjectType: TagSubjectType,
    subjectId: string,
  ) {
    await this.assertSubjectInOrg(orgId, subjectType, subjectId);
    const rows = await this.assignmentRepo.find({
      where: { orgId, subjectType, subjectId },
      relations: ['tag'],
      order: { attachedAt: 'ASC' },
    });
    const data = rows
      .filter((r) => r.tag && !r.tag.deletedAt && r.tag.isActive)
      .map((r) => ({
        assignmentId: r.id,
        tagId: r.tagId,
        label: r.tag.label,
        expirationDays: r.tag.expirationDays,
        attachedAt: r.attachedAt,
        expiresAt: r.expiresAt,
      }));
    return successResponse(data, 'Tag assignments fetched');
  }

  private computeExpiresAt(tag: Tag, attachedAt: Date): Date | null {
    if (tag.expirationDays == null || tag.expirationDays < 1 || !tag.isActive) {
      return null;
    }
    return this.addDays(attachedAt, tag.expirationDays);
  }

  /** Expiration anchored to tag definition change time (not original attach). */
  private computeExpiresAtFromChange(
    expirationDays: number | null,
    changeAt: Date,
  ): Date | null {
    if (expirationDays == null || expirationDays < 1) {
      return null;
    }
    return this.addDays(changeAt, expirationDays);
  }

  private addDays(base: Date, days: number): Date {
    const result = new Date(base);
    result.setDate(result.getDate() + days);
    return result;
  }

  private isShorteningExpiration(
    oldDays: number | null,
    newDays: number | null,
  ): boolean {
    if (oldDays == null || newDays == null) return false;
    return newDays < oldDays;
  }

  private async getActiveAssignmentsForTag(
    orgId: string,
    tagId: string,
  ): Promise<TagAssignment[]> {
    const rows = await this.assignmentRepo.find({
      where: { orgId, tagId },
    });
    return rows.filter((row) => !row.deletedAt);
  }

  private countAssignmentsToRemoveOnExpirationChange(
    assignments: TagAssignment[],
    oldExpirationDays: number | null,
    newExpirationDays: number | null,
    changeAt: Date,
  ): number {
    if (newExpirationDays == null || newExpirationDays < 1) {
      return 0;
    }
    const isNewlyAdding = oldExpirationDays == null;
    const isShortening = this.isShorteningExpiration(
      oldExpirationDays,
      newExpirationDays,
    );
    const fromChange = this.computeExpiresAtFromChange(
      newExpirationDays,
      changeAt,
    );
    let count = 0;
    for (const row of assignments) {
      if (!isNewlyAdding && isShortening) {
        const fromAttach = this.addDays(row.attachedAt, newExpirationDays);
        if (fromAttach.getTime() <= changeAt.getTime()) {
          count += 1;
          continue;
        }
      }
      if (fromChange !== null && fromChange.getTime() <= changeAt.getTime()) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Re-apply tag expiration to every active assignment (users, clients, CCs, role defaults).
   * Duration is measured from `changeAt` when the tag definition changes.
   */
  private async recalculateAssignmentExpirationsForTag(
    orgId: string,
    tag: Tag,
    previousExpirationDays: number | null,
    changeAt: Date,
  ): Promise<{ updated: number; removed: number }> {
    const assignments = await this.getActiveAssignmentsForTag(orgId, tag.id);
    const nextExpiresAt = this.computeExpiresAtFromChange(
      tag.expirationDays,
      changeAt,
    );
    const isNewlyAdding =
      previousExpirationDays == null && tag.expirationDays != null;
    const isShortening = this.isShorteningExpiration(
      previousExpirationDays,
      tag.expirationDays,
    );

    let updated = 0;
    let removed = 0;

    for (const row of assignments) {
      if (nextExpiresAt === null) {
        row.expiresAt = null;
        await this.assignmentRepo.save(row);
        updated += 1;
        continue;
      }

      if (
        !isNewlyAdding &&
        isShortening &&
        tag.expirationDays != null &&
        tag.expirationDays >= 1
      ) {
        const fromAttach = this.addDays(row.attachedAt, tag.expirationDays);
        if (fromAttach.getTime() <= changeAt.getTime()) {
          await this.assignmentRepo.softRemove(row);
          removed += 1;
          continue;
        }
      }

      if (nextExpiresAt.getTime() <= changeAt.getTime()) {
        await this.assignmentRepo.softRemove(row);
        removed += 1;
        continue;
      }

      row.expiresAt = nextExpiresAt;
      await this.assignmentRepo.save(row);
      updated += 1;
    }

    return { updated, removed };
  }

  async replaceAssignments(
    orgId: string,
    subjectType: TagSubjectType,
    subjectId: string,
    tagIds: string[],
  ) {
    await this.assertSubjectInOrg(orgId, subjectType, subjectId);
    const uniqueIds = [...new Set(tagIds)];

    const existing = await this.assignmentRepo.find({
      where: { orgId, subjectType, subjectId },
      withDeleted: true,
    });
    const active = existing.filter((row) => !row.deletedAt);
    const keepIds = new Set(uniqueIds);

    const toSoftRemove = active.filter((row) => !keepIds.has(row.tagId));
    if (toSoftRemove.length > 0) {
      await this.assignmentRepo.softRemove(toSoftRemove);
    }

    if (uniqueIds.length === 0) {
      return successResponse([], 'Tag assignments updated');
    }

    const tags = await this.tagRepo.find({
      where: { id: In(uniqueIds), orgId, isActive: true },
    });
    if (tags.length !== uniqueIds.length) {
      throw new ForbiddenException(
        'One or more tags are invalid or not in this organization',
      );
    }
    const tagById = new Map(tags.map((t) => [t.id, t]));
    const now = new Date();
    const saved: TagAssignment[] = [];

    for (const tagId of uniqueIds) {
      if (active.some((row) => row.tagId === tagId)) {
        continue;
      }

      const tag = tagById.get(tagId)!;
      const softDeleted = existing.find(
        (row) => row.tagId === tagId && row.deletedAt,
      );

      if (softDeleted) {
        softDeleted.attachedAt = now;
        softDeleted.expiresAt = this.computeExpiresAt(tag, now);
        await this.assignmentRepo.recover(softDeleted);
        saved.push(await this.assignmentRepo.save(softDeleted));
        continue;
      }

      const created = this.assignmentRepo.create({
        orgId,
        tagId,
        subjectType,
        subjectId,
        attachedAt: now,
        expiresAt: this.computeExpiresAt(tag, now),
      });
      saved.push(await this.assignmentRepo.save(created));
    }

    return successResponse(saved, 'Tag assignments updated');
  }

  async getEffectiveForUser(orgId: string, userId: string) {
    await this.assertSubjectInOrg(orgId, TagSubjectType.USER, userId);
    const user = await this.userRepo.findOne({
      where: { id: userId, deletedAt: IsNull() },
    });
    if (!user) throw new NotFoundException('User not found');

    const qb = this.assignmentRepo
      .createQueryBuilder('ta')
      .innerJoinAndSelect('ta.tag', 't')
      .where('ta.org_id = :orgId', { orgId })
      .andWhere('ta.deleted_at IS NULL')
      .andWhere('t.deleted_at IS NULL')
      .andWhere('t.is_active = true')
      .andWhere('(ta.expires_at IS NULL OR ta.expires_at > NOW())')
      .andWhere(
        '(ta.subject_type = :userSt AND ta.subject_id = :userId) OR (ta.subject_type = :roleSt AND ta.subject_id = :roleId)',
        {
          userSt: TagSubjectType.USER,
          userId,
          roleSt: TagSubjectType.ROLE,
          roleId: user.roleId,
        },
      );

    const rows = await qb.getMany();
    rows.sort((a, b) => {
      if (a.tagId !== b.tagId) {
        return (a.tag?.label ?? '').localeCompare(b.tag?.label ?? '');
      }
      const pri = (x: TagAssignment) =>
        x.subjectType === TagSubjectType.USER ? 0 : 1;
      return pri(a) - pri(b);
    });
    const seen = new Set<string>();
    const data: Array<{
      tagId: string;
      label: string;
      expirationDays: number | null;
      source: 'USER' | 'ROLE';
      attachedAt: Date;
      expiresAt: Date | null;
    }> = [];
    for (const r of rows) {
      if (!r.tag || seen.has(r.tagId)) continue;
      seen.add(r.tagId);
      data.push({
        tagId: r.tagId,
        label: r.tag.label,
        expirationDays: r.tag.expirationDays,
        source: r.subjectType === TagSubjectType.USER ? 'USER' : 'ROLE',
        attachedAt: r.attachedAt,
        expiresAt: r.expiresAt,
      });
    }
    data.sort((a, b) => a.label.localeCompare(b.label));
    return successResponse(data, 'Effective tags fetched');
  }

  private async attachRoleIdsToTags(
    orgId: string,
    tags: Tag[],
  ): Promise<TagWithRoleIds[]> {
    if (!tags.length) return [];
    const tagIds = tags.map((t) => t.id);
    const links = await this.tagRoleRepo.find({
      where: { orgId, tagId: In(tagIds) },
    });
    const byTag = new Map<string, string[]>();
    for (const link of links) {
      const list = byTag.get(link.tagId) ?? [];
      list.push(link.roleId);
      byTag.set(link.tagId, list);
    }
    return tags.map((tag) => ({
      id: tag.id,
      orgId: tag.orgId,
      label: tag.label,
      expirationDays: tag.expirationDays,
      isActive: tag.isActive,
      createdAt: tag.createdAt,
      updatedAt: tag.updatedAt,
      deletedAt: tag.deletedAt,
      organization: tag.organization,
      assignments: tag.assignments,
      tagRoles: tag.tagRoles,
      roleIds: byTag.get(tag.id) ?? [],
    }));
  }

  /** Replaces tag_roles rows (picker visibility per role). */
  private async syncTagRoles(
    orgId: string,
    tagId: string,
    roleIds: string[],
  ): Promise<void> {
    const uniqueIds = [...new Set(roleIds)];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('At least one role is required');
    }
    const roles = await this.roleRepo.find({ where: { id: In(uniqueIds) } });
    if (roles.length !== uniqueIds.length) {
      throw new BadRequestException('One or more roles are invalid');
    }
    await this.tagRoleRepo.delete({ orgId, tagId });
    const rows = uniqueIds.map((roleId) =>
      this.tagRoleRepo.create({ orgId, tagId, roleId }),
    );
    await this.tagRoleRepo.save(rows);
  }

  private resolveRoleFilterIds(params: CommonPaginationOptionType): string[] {
    const ids = new Set<string>();
    const single = params.roleId ? String(params.roleId).trim() : '';
    if (single) ids.add(single);
    const multi = params.roleIds ? String(params.roleIds) : '';
    if (multi) {
      multi
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
        .forEach((id) => ids.add(id));
    }
    return [...ids];
  }

  async purgeExpiredAssignments(): Promise<number> {
    const res = await this.assignmentRepo
      .createQueryBuilder()
      .softDelete()
      .where('expires_at IS NOT NULL')
      .andWhere('expires_at <= :now', { now: new Date() })
      .execute();
    return res.affected ?? 0;
  }
}
