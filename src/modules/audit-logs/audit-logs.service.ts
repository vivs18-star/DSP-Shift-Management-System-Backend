import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { successResponse } from '@common/utils';
import moment from 'moment';
import { AUDIT_ACTOR_USER_SELECT } from '@common/utils/audit-log-sanitize';

const LIST_SORT_COLUMNS = new Set([
  'createdAt',
  'serviceName',
  'operationType',
  'requestMethod',
  'responseStatusCode',
  'success',
  'durationMs',
]);

const LIST_SELECT = [
  'log.id',
  'log.serviceName',
  'log.operationType',
  'log.requestMethod',
  'log.responseStatusCode',
  'log.success',
  'log.errorCode',
  'log.errorMessage',
  'log.createdAt',
  'log.actorUserId',
  'actorUser.id',
  'actorUser.firstName',
  'actorUser.lastName',
  'role.slug',
];

const AUDIT_LOG_DETAIL_SELECT = [
  'log.id',
  'log.serviceName',
  'log.operationType',
  'log.requestUrl',
  'log.requestMethod',
  'log.requestHeaders',
  'log.requestBody',
  'log.responseStatusCode',
  'log.responseHeaders',
  'log.responseBody',
  'log.success',
  'log.errorMessage',
  'log.errorCode',
  'log.durationMs',
  'log.actorUserId',
  'log.orgId',
  'log.createdAt',
  'log.updatedAt',
  ...AUDIT_ACTOR_USER_SELECT,
];

export interface AuditLogsListQuery {
  page?: number;
  limit?: number;
  search?: string;
  method?: string;
  status?: string | boolean;
  hasErrorCode?: string | boolean;
  startDate?: string;
  endDate?: string;
  sortColumn?: string;
  sortOrder?: 'ASC' | 'DESC';
}

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
    private readonly logger: AppLogger,
  ) {}

  async findAll(orgId: string, query: AuditLogsListQuery) {
    try {
      const {
        page = 1,
        limit = 10,
        search,
        sortColumn = 'createdAt',
        sortOrder = 'DESC',
      } = query;

      const skip = (page - 1) * limit;
      const sortProperty = LIST_SORT_COLUMNS.has(sortColumn)
        ? sortColumn
        : 'createdAt';

      const rowsQb = this.auditLogRepository
        .createQueryBuilder('log')
        .leftJoin('log.actorUser', 'actorUser')
        .leftJoin('actorUser.role', 'role')
        .select(LIST_SELECT)
        .where('log.orgId = :orgId', { orgId });
      this.applyListFilters(rowsQb, query);

      const countQb = this.auditLogRepository
        .createQueryBuilder('log')
        .where('log.orgId = :orgId', { orgId });
      if (search) {
        countQb.leftJoin('log.actorUser', 'actorUser');
      }
      this.applyListFilters(countQb, query);

      const [rows, total] = await Promise.all([
        rowsQb
          .orderBy(`log.${sortProperty}`, sortOrder === 'ASC' ? 'ASC' : 'DESC')
          .skip(skip)
          .take(limit)
          .getMany(),
        countQb.getCount(),
      ]);

      return successResponse(
        {
          rows,
          total,
          page,
          limit,
          hasMore: skip + rows.length < total,
        },
        'Audit logs fetched successfully',
      );
    } catch (error) {
      this.logger.error(
        'Error fetching audit logs',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Error fetching audit logs');
    }
  }

  private applyListFilters(
    qb: SelectQueryBuilder<AuditLog>,
    query: AuditLogsListQuery,
  ) {
    const { search, method, status, hasErrorCode, startDate, endDate } = query;

    if (search) {
      qb.andWhere(
        `(log.operationType ILIKE :search
          OR log.requestUrl ILIKE :search
          OR log.errorCode ILIKE :search
          OR log.errorMessage ILIKE :search
          OR actorUser.firstName ILIKE :search
          OR actorUser.lastName ILIKE :search
          OR actorUser.email ILIKE :search
          OR CONCAT(COALESCE(actorUser.firstName, ''), ' ', COALESCE(actorUser.lastName, '')) ILIKE :search)`,
        { search: `%${search}%` },
      );
    }

    if (method && method !== 'all') {
      qb.andWhere('log.requestMethod = :method', {
        method: method.toUpperCase(),
      });
    }

    if (status !== undefined && status !== 'all') {
      qb.andWhere('log.success = :status', {
        status: status === 'success' || status === true,
      });
    }

    if (hasErrorCode === true || hasErrorCode === 'true') {
      qb.andWhere("log.errorCode IS NOT NULL AND log.errorCode <> ''");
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
  }

  async findOne(orgId: string, id: string) {
    try {
      const log = await this.auditLogRepository
        .createQueryBuilder('log')
        .leftJoin('log.actorUser', 'actorUser')
        .leftJoin('actorUser.role', 'role')
        .select(AUDIT_LOG_DETAIL_SELECT)
        .where('log.id = :id', { id })
        .andWhere('log.orgId = :orgId', { orgId })
        .getOne();

      if (!log) {
        throw new NotFoundException('Audit log not found');
      }

      return successResponse(log, 'Audit log fetched successfully');
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        'Error fetching audit log',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Error fetching audit log');
    }
  }

  async log(data: Partial<AuditLog>): Promise<AuditLog | undefined> {
    try {
      return await this.auditLogRepository.save(
        this.auditLogRepository.create(data),
      );
    } catch (error) {
      this.logger.error(
        'Failed to save audit log',
        error instanceof Error ? error : { detail: String(error) },
      );
      return undefined;
    }
  }
}
