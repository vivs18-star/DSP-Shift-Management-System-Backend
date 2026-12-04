import { BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import {
  resolveListSortColumn,
  resolveListSortOrder,
} from './list-sort-query.helpers';
import { VISIT_LIST_SORT_COLUMNS } from '@common/constants/list-sort.constants';
import { plainToInstance } from 'class-transformer';
import { UserListQueryDto } from '@modules/user/dto/user-list-query.dto';
import { VisitListQueryDto } from '@modules/visit/dto/visit-list-query.dto';
import { PatientListQueryDto } from '@modules/patient/dto/patient-list-query.dto';
import { GetActivityLogsDto } from '@modules/activity-logs/dto/get-activity-logs.dto';

describe('list sort query validation (CRIT-SEC-05)', () => {
  it('rejects SQL injection in user list sortColumn', async () => {
    const dto = plainToInstance(UserListQueryDto, {
      sortColumn: 'createdAt,(SELECT 1)',
      sortOrder: 'ASC',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'sortColumn')).toBe(true);
  });

  it('rejects SQL injection in visit list sortColumn', async () => {
    const dto = plainToInstance(VisitListQueryDto, {
      sortColumn: 'createdAt,(SELECT 1)',
      sortOrder: 'DESC',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'sortColumn')).toBe(true);
  });

  it('rejects invalid sortOrder on patient list', async () => {
    const dto = plainToInstance(PatientListQueryDto, {
      sortColumn: 'firstName',
      sortOrder: 'DROP TABLE',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'sortOrder')).toBe(true);
  });

  it('resolveListSortColumn rejects injection probes', () => {
    expect(() =>
      resolveListSortColumn(
        'createdAt,(SELECT 1)',
        VISIT_LIST_SORT_COLUMNS,
        'createdAt',
      ),
    ).toThrow(BadRequestException);
  });

  it('resolveListSortOrder rejects invalid values', () => {
    expect(() => resolveListSortOrder('INVALID')).toThrow(BadRequestException);
  });

  it('accepts lowercase sortOrder on activity logs', async () => {
    const dto = plainToInstance(GetActivityLogsDto, {
      sortColumn: 'createdAt',
      sortOrder: 'asc',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.sortOrder).toBe('ASC');
  });
});
