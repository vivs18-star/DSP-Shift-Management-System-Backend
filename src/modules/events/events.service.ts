import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CalendarEvent } from './entities/event.entity';
import { EventTarget, EventTargetType } from './entities/event-target.entity';
import { EventIcsToken } from './entities/event-ics-token.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EventsCalendarQueryDto } from './dto/events-calendar-query.dto';
import { CreateLinkedEventDto } from './dto/create-linked-event.dto';
import type { AuthTokenPayload } from '@common/types';
import { Roles } from '@common/constants';
import { successResponse } from '@common/utils';
import {
  escapeIcsText,
  buildAllDayIcsDateRange,
  formatIcsDateUtc,
  isUserTargetedByEvent,
} from './event-targeting.util';

interface TargetInput {
  userIds?: string[];
  roleIds?: string[];
  groupIds?: string[];
}

@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(CalendarEvent)
    private readonly eventRepository: Repository<CalendarEvent>,
    @InjectRepository(EventTarget)
    private readonly targetRepository: Repository<EventTarget>,
    @InjectRepository(EventIcsToken)
    private readonly icsTokenRepository: Repository<EventIcsToken>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
    @InjectRepository(Group)
    private readonly groupRepository: Repository<Group>,
    @InjectRepository(GroupMember)
    private readonly groupMemberRepository: Repository<GroupMember>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  private isAdminRole(role?: string): boolean {
    return role === Roles.ADMIN || role === Roles.SUPERADMIN;
  }

  private assertValidDateRange(startsAt: Date, endsAt: Date) {
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('Invalid start or end date');
    }
    if (endsAt.getTime() < startsAt.getTime()) {
      throw new BadRequestException('endsAt must be on or after startsAt');
    }
  }

  private buildTargetRows(
    eventId: string,
    targeting: TargetInput,
  ): Partial<EventTarget>[] {
    const rows: Partial<EventTarget>[] = [];
    for (const targetId of targeting.userIds ?? []) {
      rows.push({
        eventId,
        targetType: EventTargetType.USER,
        targetId,
      });
    }
    for (const targetId of targeting.roleIds ?? []) {
      rows.push({
        eventId,
        targetType: EventTargetType.ROLE,
        targetId,
      });
    }
    for (const targetId of targeting.groupIds ?? []) {
      rows.push({
        eventId,
        targetType: EventTargetType.GROUP,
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

  private visibilitySql(
    alias: string,
    params: {
      userId: string;
      roleId: string;
      groupIds: string[];
    },
  ): { clause: string; params: Record<string, unknown> } {
    const groupClause =
      params.groupIds.length > 0
        ? `OR EXISTS (
            SELECT 1 FROM calendar_event_targets t
            WHERE t.event_id = ${alias}.id
              AND t.target_type = 'GROUP' AND t.target_id IN (:...groupIds)
          )`
        : '';

    return {
      clause: `(${alias}.target_all_users = true
        OR EXISTS (
          SELECT 1 FROM calendar_event_targets t
          WHERE t.event_id = ${alias}.id
            AND t.target_type = 'USER' AND t.target_id = :userId
        )
        OR EXISTS (
          SELECT 1 FROM calendar_event_targets t
          WHERE t.event_id = ${alias}.id
            AND t.target_type = 'ROLE' AND t.target_id = :roleId
        )
        ${groupClause}
      )`,
      params: {
        userId: params.userId,
        roleId: params.roleId,
        groupIds: params.groupIds.length > 0 ? params.groupIds : [''],
      },
    };
  }

  private toCalendarItem(event: CalendarEvent) {
    return {
      id: event.id,
      title: event.title,
      description: event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      isAllDay: event.isAllDay,
      location: event.location,
      reminder1Minutes: event.reminder1Minutes,
      reminder2Minutes: event.reminder2Minutes,
      targetAllUsers: event.targetAllUsers,
      announcementId: event.announcementId,
      createdBy: event.createdBy,
      creator: event.creator
        ? {
            id: event.creator.id,
            firstName: event.creator.firstName,
            lastName: event.creator.lastName,
          }
        : null,
      occurrenceDate: event.startsAt.toISOString().slice(0, 10),
      start: event.startsAt.toISOString(),
      end: event.endsAt.toISOString(),
    };
  }

  private async persistEvent(
    manager: EntityManager,
    fields: {
      orgId: string;
      title: string;
      description: string | null;
      startsAt: Date;
      endsAt: Date;
      isAllDay: boolean;
      location: string | null;
      reminder1Minutes: number | null;
      reminder2Minutes: number | null;
      targetAllUsers: boolean;
      announcementId: string | null;
      createdBy: string | null;
      updatedBy: string | null;
    },
    targeting: TargetInput,
  ): Promise<CalendarEvent> {
    const event = manager.create(CalendarEvent, fields);
    const saved = await manager.save(CalendarEvent, event);

    if (!fields.targetAllUsers) {
      const targetRows = this.buildTargetRows(saved.id, targeting);
      if (targetRows.length > 0) {
        await manager.save(
          EventTarget,
          targetRows.map((row) => manager.create(EventTarget, row)),
        );
      }
    }

    return saved;
  }

  async create(dto: CreateEventDto, user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.assertValidDateRange(startsAt, endsAt);

    const isAdmin = this.isAdminRole(user.role);

    let targetAllUsers = Boolean(dto.targetAllUsers);
    let userIds = dto.userIds;
    let roleIds = dto.roleIds;
    let groupIds = dto.groupIds;

    if (!isAdmin) {
      // DSP (and other non-admin roles) may only create personal events.
      targetAllUsers = false;
      userIds = [user.id as string];
      roleIds = undefined;
      groupIds = undefined;
    } else {
      this.assertValidTargeting({
        targetAllUsers,
        userIds,
        roleIds,
        groupIds,
      });
      if (!targetAllUsers) {
        await this.assertTargetsBelongToOrg(orgId, { userIds, groupIds });
      }
    }

    const result = await this.dataSource.transaction(async (manager) => {
      return this.persistEvent(
        manager,
        {
          orgId,
          title: dto.title,
          description: dto.description ?? null,
          startsAt,
          endsAt,
          isAllDay: Boolean(dto.isAllDay),
          location: dto.location ?? null,
          reminder1Minutes:
            dto.reminder1Minutes === undefined ? null : dto.reminder1Minutes,
          reminder2Minutes:
            dto.reminder2Minutes === undefined ? null : dto.reminder2Minutes,
          targetAllUsers,
          announcementId: dto.announcementId ?? null,
          createdBy: user.id ?? null,
          updatedBy: user.id ?? null,
        },
        { userIds, roleIds, groupIds },
      );
    });

    return successResponse({ id: result.id }, 'Event created successfully');
  }

  /**
   * Creates an event linked to an announcement, reusing the announcement audience.
   * Intended to run inside the caller's transaction when possible.
   */
  async createLinkedFromAnnouncement(
    announcementId: string,
    orgId: string,
    actorUserId: string | null,
    audience: {
      targetAllUsers: boolean;
      userIds?: string[];
      roleIds?: string[];
      groupIds?: string[];
    },
    linked: CreateLinkedEventDto,
    manager?: EntityManager,
  ): Promise<{ id: string }> {
    const startsAt = new Date(linked.startsAt);
    const endsAt = new Date(linked.endsAt);
    this.assertValidDateRange(startsAt, endsAt);

    if (!audience.targetAllUsers) {
      this.assertValidTargeting(audience);
      await this.assertTargetsBelongToOrg(orgId, {
        userIds: audience.userIds,
        groupIds: audience.groupIds,
      });
    }

    const run = async (txn: EntityManager) => {
      return this.persistEvent(
        txn,
        {
          orgId,
          title: linked.title,
          description: linked.description ?? null,
          startsAt,
          endsAt,
          isAllDay: Boolean(linked.isAllDay),
          location: linked.location ?? null,
          reminder1Minutes:
            linked.reminder1Minutes === undefined
              ? null
              : linked.reminder1Minutes,
          reminder2Minutes:
            linked.reminder2Minutes === undefined
              ? null
              : linked.reminder2Minutes,
          targetAllUsers: Boolean(audience.targetAllUsers),
          announcementId,
          createdBy: actorUserId,
          updatedBy: actorUserId,
        },
        {
          userIds: audience.userIds,
          roleIds: audience.roleIds,
          groupIds: audience.groupIds,
        },
      );
    };

    const saved = manager
      ? await run(manager)
      : await this.dataSource.transaction(run);

    return { id: saved.id };
  }

  private async loadEventOrThrow(id: string, orgId: string) {
    const event = await this.eventRepository
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.targets', 'target')
      .leftJoin('e.creator', 'creator')
      .addSelect(['creator.id', 'creator.firstName', 'creator.lastName'])
      .where('e.id = :id', { id })
      .andWhere('e.orgId = :orgId', { orgId })
      .andWhere('e.deletedAt IS NULL')
      .getOne();
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    return event;
  }

  private async assertCanViewEvent(
    event: CalendarEvent,
    user: AuthTokenPayload,
  ) {
    if (this.isAdminRole(user.role)) return;
    const groupIds = await this.getUserGroupIds(user.id as string, event.orgId);
    const targeted = isUserTargetedByEvent(
      event.targetAllUsers,
      event.targets ?? [],
      {
        userId: user.id as string,
        roleId: user.role_id as string,
        groupIds,
      },
    );
    if (!targeted) {
      throw new ForbiddenException('This event is not addressed to you');
    }
  }

  private assertCanMutateEvent(event: CalendarEvent, user: AuthTokenPayload) {
    if (this.isAdminRole(user.role)) return;
    if (event.createdBy !== user.id) {
      throw new ForbiddenException('You can only edit events you created');
    }
  }

  async findOne(id: string, user: AuthTokenPayload) {
    const event = await this.loadEventOrThrow(id, user.org_id as string);
    await this.assertCanViewEvent(event, user);

    const targets = event.targets ?? [];
    return successResponse({
      ...this.toCalendarItem(event),
      targets: targets.map((t) => ({
        id: t.id,
        eventId: t.eventId,
        targetType: t.targetType,
        targetId: t.targetId,
      })),
      userIds: targets
        .filter((t) => t.targetType === EventTargetType.USER)
        .map((t) => t.targetId),
      roleIds: targets
        .filter((t) => t.targetType === EventTargetType.ROLE)
        .map((t) => t.targetId),
      groupIds: targets
        .filter((t) => t.targetType === EventTargetType.GROUP)
        .map((t) => t.targetId),
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
    });
  }

  async getCalendar(query: EventsCalendarQueryDto, user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    const start = new Date(query.start);
    const end = new Date(query.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid start or end date');
    }

    const isAdmin = this.isAdminRole(user.role);
    let visibilityUserId = user.id as string;
    let visibilityRoleId = user.role_id as string;

    if (isAdmin && query.userId) {
      const membership = await this.orgUserRepository.count({
        where: { orgId, userId: query.userId },
      });
      if (!membership) {
        throw new BadRequestException(
          'Filter user does not belong to this organization',
        );
      }
      visibilityUserId = query.userId;
      const ou = await this.orgUserRepository
        .createQueryBuilder('ou')
        .innerJoin('ou.user', 'u')
        .select('u.roleId', 'roleId')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('ou.userId = :userId', { userId: query.userId })
        .getRawOne<{ roleId: string }>();
      visibilityRoleId = ou?.roleId ?? visibilityRoleId;
    }

    const qb = this.eventRepository
      .createQueryBuilder('e')
      .leftJoin('e.creator', 'creator')
      .addSelect(['creator.id', 'creator.firstName', 'creator.lastName'])
      .where('e.orgId = :orgId', { orgId })
      .andWhere('e.deletedAt IS NULL')
      .andWhere('e.startsAt <= :end', { end })
      .andWhere('e.endsAt >= :start', { start });

    // Admins see all org events unless filtering to a specific user.
    // DSP / other roles only see events targeted to them.
    if (!isAdmin || query.userId) {
      const groupIds = await this.getUserGroupIds(visibilityUserId, orgId);
      const { clause, params } = this.visibilitySql('e', {
        userId: visibilityUserId,
        roleId: visibilityRoleId,
        groupIds,
      });
      qb.andWhere(clause, params);
    }

    qb.orderBy('e.startsAt', 'ASC');
    const rows = await qb.getMany();

    return successResponse(rows.map((e) => this.toCalendarItem(e)));
  }

  async update(id: string, dto: UpdateEventDto, user: AuthTokenPayload) {
    const orgId = user.org_id as string;
    const event = await this.loadEventOrThrow(id, orgId);
    this.assertCanMutateEvent(event, user);

    const isAdmin = this.isAdminRole(user.role);

    const startsAt =
      dto.startsAt !== undefined ? new Date(dto.startsAt) : event.startsAt;
    const endsAt =
      dto.endsAt !== undefined ? new Date(dto.endsAt) : event.endsAt;
    this.assertValidDateRange(startsAt, endsAt);

    const hasUserIds = dto.userIds !== undefined;
    const hasRoleIds = dto.roleIds !== undefined;
    const hasGroupIds = dto.groupIds !== undefined;
    const isRetargeting =
      dto.targetAllUsers !== undefined ||
      hasUserIds ||
      hasRoleIds ||
      hasGroupIds;

    if (isRetargeting && !isAdmin) {
      throw new ForbiddenException(
        'Only admins can change event audience targeting',
      );
    }

    const existingTargets = event.targets ?? [];
    const existingUserIds = existingTargets
      .filter((t) => t.targetType === EventTargetType.USER)
      .map((t) => t.targetId);
    const existingRoleIds = existingTargets
      .filter((t) => t.targetType === EventTargetType.ROLE)
      .map((t) => t.targetId);
    const existingGroupIds = existingTargets
      .filter((t) => t.targetType === EventTargetType.GROUP)
      .map((t) => t.targetId);

    const finalTargetAllUsers = dto.targetAllUsers ?? event.targetAllUsers;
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
      await this.assertTargetsBelongToOrg(orgId, {
        userIds: hasUserIds ? dto.userIds : undefined,
        groupIds: hasGroupIds ? dto.groupIds : undefined,
      });
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.update(CalendarEvent, id, {
        title: dto.title ?? event.title,
        description:
          dto.description !== undefined
            ? (dto.description ?? null)
            : event.description,
        startsAt,
        endsAt,
        isAllDay:
          dto.isAllDay !== undefined ? Boolean(dto.isAllDay) : event.isAllDay,
        location:
          dto.location !== undefined ? (dto.location ?? null) : event.location,
        reminder1Minutes:
          dto.reminder1Minutes !== undefined
            ? dto.reminder1Minutes
            : event.reminder1Minutes,
        reminder2Minutes:
          dto.reminder2Minutes !== undefined
            ? dto.reminder2Minutes
            : event.reminder2Minutes,
        targetAllUsers: finalTargetAllUsers,
        updatedBy: user.id ?? null,
      });

      if (!isRetargeting) return;

      if (finalTargetAllUsers) {
        await manager.delete(EventTarget, { eventId: id });
        return;
      }

      const typesToReplace: EventTargetType[] = [];
      if (hasUserIds) typesToReplace.push(EventTargetType.USER);
      if (hasRoleIds) typesToReplace.push(EventTargetType.ROLE);
      if (hasGroupIds) typesToReplace.push(EventTargetType.GROUP);

      if (typesToReplace.length > 0) {
        await manager.delete(EventTarget, {
          eventId: id,
          targetType: In(typesToReplace),
        });
      }

      const targetRows = this.buildTargetRows(id, {
        userIds: hasUserIds ? dto.userIds : undefined,
        roleIds: hasRoleIds ? dto.roleIds : undefined,
        groupIds: hasGroupIds ? dto.groupIds : undefined,
      });
      if (targetRows.length > 0) {
        await manager.save(
          EventTarget,
          targetRows.map((row) => manager.create(EventTarget, row)),
        );
      }
    });

    return successResponse({ id }, 'Event updated successfully');
  }

  async remove(id: string, user: AuthTokenPayload) {
    const event = await this.loadEventOrThrow(id, user.org_id as string);
    this.assertCanMutateEvent(event, user);
    await this.eventRepository.softDelete(event.id);
    return successResponse({ id }, 'Event deleted successfully');
  }

  // ── ICS subscription ──────────────────────────────────────────────

  private generateIcsTokenValue(): string {
    return randomBytes(32).toString('hex');
  }

  async getOrCreateIcsToken(user: AuthTokenPayload) {
    const userId = user.id as string;
    const orgId = user.org_id as string;

    let row = await this.icsTokenRepository
      .createQueryBuilder('t')
      .where('t.userId = :userId', { userId })
      .andWhere('t.orgId = :orgId', { orgId })
      .andWhere('t.revokedAt IS NULL')
      .getOne();

    if (!row) {
      row = await this.icsTokenRepository.save(
        this.icsTokenRepository.create({
          userId,
          orgId,
          token: this.generateIcsTokenValue(),
          revokedAt: null,
        }),
      );
    }

    return successResponse({
      token: row.token,
      createdAt: row.createdAt,
      path: `/api/events/ical/${row.token}.ics`,
    });
  }

  async regenerateIcsToken(user: AuthTokenPayload) {
    const userId = user.id as string;
    const orgId = user.org_id as string;

    const result = await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update(EventIcsToken)
        .set({ revokedAt: new Date() })
        .where('user_id = :userId', { userId })
        .andWhere('org_id = :orgId', { orgId })
        .andWhere('revoked_at IS NULL')
        .execute();

      const created = await manager.save(
        EventIcsToken,
        manager.create(EventIcsToken, {
          userId,
          orgId,
          token: this.generateIcsTokenValue(),
          revokedAt: null,
        }),
      );
      return created;
    });

    return successResponse(
      {
        token: result.token,
        createdAt: result.createdAt,
        path: `/api/events/ical/${result.token}.ics`,
      },
      'ICS subscription token regenerated',
    );
  }

  async revokeIcsToken(user: AuthTokenPayload) {
    const userId = user.id as string;
    const orgId = user.org_id as string;
    await this.icsTokenRepository
      .createQueryBuilder()
      .update(EventIcsToken)
      .set({ revokedAt: new Date() })
      .where('user_id = :userId', { userId })
      .andWhere('org_id = :orgId', { orgId })
      .andWhere('revoked_at IS NULL')
      .execute();
    return successResponse({ revoked: true }, 'ICS subscription revoked');
  }

  async buildIcsFeedByToken(token: string): Promise<string> {
    const tokenRow = await this.icsTokenRepository
      .createQueryBuilder('t')
      .where('t.token = :token', { token })
      .andWhere('t.revokedAt IS NULL')
      .getOne();

    if (!tokenRow) {
      throw new NotFoundException('ICS feed not found');
    }

    const roleRow = await this.dataSource
      .createQueryBuilder()
      .select('u.role_id', 'roleId')
      .from('users', 'u')
      .where('u.id = :id', { id: tokenRow.userId })
      .getRawOne<{ roleId: string }>();

    const userId = tokenRow.userId;
    const orgId = tokenRow.orgId;
    const roleId = roleRow?.roleId ?? '';
    const groupIds = await this.getUserGroupIds(userId, orgId);

    const horizonStart = new Date();
    horizonStart.setUTCMonth(horizonStart.getUTCMonth() - 1);
    const horizonEnd = new Date();
    horizonEnd.setUTCFullYear(horizonEnd.getUTCFullYear() + 1);

    const qb = this.eventRepository
      .createQueryBuilder('e')
      .where('e.orgId = :orgId', { orgId })
      .andWhere('e.deletedAt IS NULL')
      .andWhere('e.startsAt <= :end', { end: horizonEnd })
      .andWhere('e.endsAt >= :start', { start: horizonStart });

    const { clause, params } = this.visibilitySql('e', {
      userId,
      roleId,
      groupIds,
    });
    qb.andWhere(clause, params);
    qb.orderBy('e.startsAt', 'ASC');

    const events = await qb.getMany();

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//RiverGrand//Events//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Unity Events',
    ];

    const nowStamp = formatIcsDateUtc(new Date());

    for (const event of events) {
      const title = `U-${event.title}`;
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${event.id}@rivergrand`);
      lines.push(`DTSTAMP:${nowStamp}`);

      if (event.isAllDay) {
        const { startDay, endExclusiveDay } = buildAllDayIcsDateRange(
          event.startsAt,
          event.endsAt,
        );
        lines.push(`DTSTART;VALUE=DATE:${startDay}`);
        lines.push(`DTEND;VALUE=DATE:${endExclusiveDay}`);
      } else {
        lines.push(`DTSTART:${formatIcsDateUtc(event.startsAt)}`);
        lines.push(`DTEND:${formatIcsDateUtc(event.endsAt)}`);
      }

      lines.push(`SUMMARY:${escapeIcsText(title)}`);
      // Omit free-text description from the public ICS token feed (minimum necessary).
      if (event.location) {
        lines.push(`LOCATION:${escapeIcsText(event.location)}`);
      }

      for (const minutes of [event.reminder1Minutes, event.reminder2Minutes]) {
        if (minutes === null || minutes === undefined) continue;
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${escapeIcsText(title)}`);
        lines.push(`TRIGGER:-PT${minutes}M`);
        lines.push('END:VALARM');
      }

      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }
}
