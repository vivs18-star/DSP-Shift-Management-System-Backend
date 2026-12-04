import {
  Injectable,
  NotFoundException,
  // ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { Group, GroupStatus } from './entities/group.entity';
import { GroupMember } from './entities/group-member.entity';
import { CreateGroupDto } from './dto/create-group.dto';
import { UpdateGroupDto } from './dto/update-group.dto';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { ACTIVITY_LOGS } from '@common/constants';
import { successResponse } from '@common/utils';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { TriggerType } from '@modules/workflow/types';

const GROUP_FIELD_UPDATE_FIELDS = ['name'];

function buildChangedFields(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
  fields: string[],
): Record<string, { oldValue: unknown; newValue: unknown }> {
  return fields.reduce<
    Record<string, { oldValue: unknown; newValue: unknown }>
  >((acc, field) => {
    const oldValue = previous[field];
    const newValue = current[field];
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      acc[field] = { oldValue, newValue };
    }
    return acc;
  }, {});
}

@Injectable()
export class GroupService {
  constructor(
    @InjectRepository(Group)
    private readonly groupRepository: Repository<Group>,
    @InjectRepository(GroupMember)
    private readonly groupMemberRepository: Repository<GroupMember>,
    private readonly activityLogger: ActivityLogsService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async create(createGroupDto: CreateGroupDto, user: AuthTokenPayload) {
    const { memberIds, ...groupData } = createGroupDto;

    const group = this.groupRepository.create({
      ...groupData,
      orgId: user.org_id,
      createdBy: user.id,
      updatedBy: user.id,
    });

    const savedGroup = await this.groupRepository.save(group);

    if (memberIds?.length) {
      const members = memberIds.map((userId) =>
        this.groupMemberRepository.create({
          groupId: savedGroup.id,
          userId,
          createdBy: user.id,
        }),
      );
      await this.groupMemberRepository.save(members);
    }

    await this.activityLogger.success(ACTIVITY_LOGS.CREATE_GROUP, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Group',
      description: `Group "${savedGroup.name}" created successfully`,
    });

    if (user.org_id) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          user.org_id,
          'GROUP',
          TriggerType.CREATION,
          savedGroup as unknown as Record<string, unknown>,
        ),
      );
    }

    return successResponse({ id: savedGroup.id }, 'Group created successfully');
  }

  async findAll(
    user: AuthTokenPayload,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
      };
    },
  ) {
    const {
      options: {
        page = 1,
        limit = 10,
        search = '',
        sortColumn = 'createdAt',
        sortOrder = 'DESC',
      } = {},
      status,
    } = params;

    const pageNum = Number(page);
    const limitNum = Number(limit);
    const skip = (pageNum - 1) * limitNum;

    const qb = this.groupRepository
      .createQueryBuilder('group')
      .leftJoin('group.members', 'member')
      .addSelect('COUNT(member.userId)', 'memberCount')
      .where('group.orgId = :orgId', { orgId: user.org_id })
      .andWhere('group.deletedAt IS NULL')
      .groupBy('group.id');

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('group.name ILIKE :search', { search: `%${search}%` })
            .orWhere('group.description ILIKE :search', {
              search: `%${search}%`,
            });
        }),
      );
    }

    if (status && status !== 'all') {
      qb.andWhere('group.status = :status', { status });
    }

    const validSortColumns: Record<string, string> = {
      name: 'group.name',
      status: 'group.status',
      createdAt: 'group.createdAt',
      memberCount: 'memberCount',
    };
    const orderColumn = validSortColumns[sortColumn] || 'group.createdAt';
    const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';
    qb.orderBy(orderColumn, order);

    const countQb = qb.clone();
    const total = await countQb.getCount();

    const rawAndEntities = await qb
      .skip(skip)
      .take(limitNum)
      .getRawAndEntities();

    const rows = rawAndEntities.entities.map((group, idx) => {
      const raw = rawAndEntities.raw[idx] as
        | { memberCount?: string | number }
        | undefined;
      return {
        ...group,
        memberCount: Number(raw?.memberCount ?? 0),
      };
    });

    return successResponse(
      {
        rows,
        total,
        page: pageNum,
        limit: limitNum,
        hasMore: skip + rows.length < total,
      },
      'Groups fetched successfully',
    );
  }

  async findOne(id: string, orgId?: string) {
    const qb = this.groupRepository
      .createQueryBuilder('group')
      .leftJoinAndSelect('group.members', 'member')
      .leftJoinAndSelect('member.user', 'user')
      .leftJoinAndSelect('user.role', 'role')
      .where('group.id = :id', { id })
      .andWhere('group.deletedAt IS NULL');

    if (orgId) {
      qb.andWhere('group.orgId = :orgId', { orgId });
    }

    const group = await qb.getOne();

    if (!group) {
      throw new NotFoundException(`Group not found`);
    }

    const result = {
      ...group,
      memberCount: group.members?.length || 0,
      members: (group.members || []).map((m) => ({
        userId: m.userId,
        firstName: m.user?.firstName,
        lastName: m.user?.lastName,
        email: m.user?.email,
        role: m.user?.role
          ? { name: m.user.role.name, slug: m.user.role.slug }
          : null,
      })),
    };

    return successResponse(result, 'Group fetched successfully');
  }

  async update(
    id: string,
    updateGroupDto: UpdateGroupDto,
    user: AuthTokenPayload,
  ) {
    const group = await this.groupRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: null as any },
    });

    if (!group) {
      throw new NotFoundException(`Group not found`);
    }

    const { memberIds, ...groupData } = updateGroupDto;
    const previousRecord = group as unknown as Record<string, unknown>;
    const currentRecord = {
      ...previousRecord,
      ...groupData,
    };
    const changedFields = buildChangedFields(
      previousRecord,
      currentRecord,
      GROUP_FIELD_UPDATE_FIELDS,
    );

    await this.groupRepository.update(id, {
      ...groupData,
      updatedBy: user.id,
    });

    if (memberIds !== undefined) {
      await this.groupMemberRepository.delete({ groupId: id });

      if (memberIds.length > 0) {
        const members = memberIds.map((userId) =>
          this.groupMemberRepository.create({
            groupId: id,
            userId,
            createdBy: user.id,
          }),
        );
        await this.groupMemberRepository.save(members);
      }
    }

    await this.activityLogger.success(ACTIVITY_LOGS.UPDATE_GROUP, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Group',
      description: `Group "${group.name}" updated successfully`,
    });

    const statusChanged =
      groupData.status !== undefined &&
      groupData.status !== (group.status as GroupStatus);
    if (user.org_id) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(user.org_id, 'GROUP', TriggerType.UPDATE, {
          ...group,
          ...groupData,
        }),
      );
      if (Object.keys(changedFields).length > 0) {
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(
            user.org_id,
            'GROUP',
            TriggerType.FIELD_UPDATE,
            currentRecord,
            {
              previousRecord,
              changedFields,
            },
          ),
        );
      }
      if (statusChanged) {
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(
            user.org_id,
            'GROUP',
            TriggerType.STATUS_CHANGE,
            { ...group, ...groupData },
          ),
        );
      }
    }

    return successResponse({ id }, 'Group updated successfully');
  }

  async remove(id: string, user: AuthTokenPayload) {
    const group = await this.groupRepository.findOne({
      where: { id, orgId: user.org_id, deletedAt: null as any },
    });

    if (!group) {
      throw new NotFoundException(`Group not found`);
    }

    await this.groupRepository.softRemove(group);
    await this.groupRepository.update(id, {
      deletedBy: user.id,
    });

    await this.activityLogger.success(ACTIVITY_LOGS.DELETE_GROUP, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Group',
      description: `Group "${group.name}" deleted successfully`,
    });

    if (user.org_id) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          user.org_id,
          'GROUP',
          TriggerType.DELETION,
          group as unknown as Record<string, unknown>,
        ),
      );
    }

    return successResponse({ id }, 'Group deleted successfully');
  }
}
