import {
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ACTIVITY_LOG_LIST_SORT_COLUMNS } from '@common/constants/list-sort.constants';
import {
  resolveListSortColumn,
  resolveListSortOrder,
} from '@common/dto/list-sort-query.helpers';
import { InjectRepository } from '@nestjs/typeorm';
import { ActivityLog } from './entities/activity-logs.entity';
import { Repository } from 'typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { GetActivityLogsDto } from './dto/get-activity-logs.dto';
import { successResponse } from '@common/utils';
import moment from 'moment';
import { AUDIT_ACTOR_USER_SELECT } from '@common/utils/audit-log-sanitize';

const ACTIVITY_LOG_SELECT = [
  'log.id',
  'log.orgId',
  'log.actorUserId',
  'log.targetUserId',
  'log.roleId',
  'log.action',
  'log.resource',
  'log.description',
  'log.status',
  'log.createdAt',
  ...AUDIT_ACTOR_USER_SELECT,
];

@Injectable()
export class ActivityLogsService {
  constructor(
    @InjectRepository(ActivityLog)
    private readonly activityLogRepository: Repository<ActivityLog>,
    private readonly logger: AppLogger,
  ) {}

  async findAll(orgId: string, query: GetActivityLogsDto) {
    try {
      const {
        page = 1,
        limit = 10,
        search,
        role,
        status,
        startDate,
        endDate,
        activityScope = 'all',
      } = query;
      const sortColumn = resolveListSortColumn(
        query.sortColumn,
        ACTIVITY_LOG_LIST_SORT_COLUMNS,
        'createdAt',
      );
      const sortOrder = resolveListSortOrder(query.sortOrder, 'DESC');

      const skip = (page - 1) * limit;

      const qb = this.activityLogRepository
        .createQueryBuilder('log')
        .leftJoin('log.actorUser', 'actorUser')
        .leftJoin('actorUser.role', 'role')
        .select(ACTIVITY_LOG_SELECT)
        .where('log.orgId = :orgId', { orgId });

      if (search) {
        qb.andWhere(
          '(log.action ILIKE :search OR log.description ILIKE :search OR actorUser.firstName ILIKE :search OR actorUser.lastName ILIKE :search)',
          { search: `%${search}%` },
        );
      }

      if (role && role !== 'all') {
        if (role.toUpperCase() === 'SYSTEM') {
          qb.andWhere('log.actorUserId IS NULL');
        } else {
          qb.andWhere('role.slug = :role', { role: role });
        }
      }

      if (status && status !== 'all') {
        qb.andWhere('log.status = :status', { status: status.toUpperCase() });
      }

      if (activityScope === 'high_level') {
        qb.andWhere(
          `(
            log.status = :failedStatus
            OR log.action ILIKE :loginKeyword
            OR log.action ILIKE :signInKeyword
            OR log.action ILIKE :createKeyword
            OR log.action ILIKE :updateKeyword
            OR log.action ILIKE :changeKeyword
            OR log.description ILIKE :loginKeyword
            OR log.description ILIKE :signInKeyword
            OR log.description ILIKE :createKeyword
            OR log.description ILIKE :updateKeyword
            OR log.description ILIKE :changeKeyword
          )`,
          {
            failedStatus: 'FAILED',
            loginKeyword: '%login%',
            signInKeyword: '%sign in%',
            createKeyword: '%create%',
            updateKeyword: '%update%',
            changeKeyword: '%change%',
          },
        );
      }

      if (startDate || endDate) {
        const start = startDate
          ? moment(startDate).startOf('day').toDate()
          : null;
        const end = endDate ? moment(endDate).endOf('day').toDate() : null;

        if (start && end) {
          qb.andWhere('log.createdAt BETWEEN :start AND :end', { start, end });
        } else if (start) {
          qb.andWhere('log.createdAt >= :start', { start });
        } else if (end) {
          qb.andWhere('log.createdAt <= :end', { end });
        }
      }

      qb.orderBy(`log.${sortColumn}`, sortOrder);

      const [rows, total] = await qb.skip(skip).take(limit).getManyAndCount();

      return successResponse(
        {
          rows,
          total,
          page,
          limit,
          hasMore: skip + rows.length < total,
        },
        'Activity logs fetched successfully',
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        'Error fetching activity logs',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Error fetching activity logs');
    }
  }

  async findOne(orgId: string, id: string) {
    try {
      const log = await this.activityLogRepository
        .createQueryBuilder('log')
        .leftJoin('log.actorUser', 'actorUser')
        .leftJoin('actorUser.role', 'role')
        .select(ACTIVITY_LOG_SELECT)
        .where('log.id = :id', { id })
        .andWhere('log.orgId = :orgId', { orgId })
        .getOne();

      if (!log) {
        throw new NotFoundException('Activity log not found');
      }

      return successResponse(log, 'Activity log fetched successfully');
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        'Error fetching activity log',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Error fetching activity log');
    }
  }

  log(data: Partial<ActivityLog>) {
    try {
      return this.activityLogRepository.save(
        this.activityLogRepository.create(data),
      );
    } catch (error) {
      this.logger.error(
        'Activity log save failed',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Something went wrong');
    }
  }

  success(action: string, data: Partial<ActivityLog>) {
    return this.log({
      action,
      status: 'SUCCESS',
      ...data,
    });
  }

  failure(action: string, data: Partial<ActivityLog>) {
    return this.log({
      action,
      status: 'FAILED',
      ...data,
    });
  }
}
