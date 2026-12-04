import { BadRequestException } from '@nestjs/common';
import {
  LIST_SORT_ORDERS,
  type ListSortOrder,
} from '@common/constants/list-sort.constants';

export function emptyToUndefined(value: unknown): unknown {
  if (value === '' || value == null) return undefined;
  return value;
}

/** Uppercase for `@IsIn(['ASC','DESC'])`; invalid strings fail validation instead of being dropped. */
export function normalizeListSortOrderInput(value: unknown): unknown {
  if (value === '' || value == null) return undefined;
  if (typeof value === 'string') return value.trim().toUpperCase();
  return value;
}

/** Defense-in-depth allowlist before interpolating sort fields into SQL. */
export function resolveListSortColumn(
  sortColumn: unknown,
  allowed: readonly string[],
  defaultColumn: string,
): string {
  if (sortColumn === undefined || sortColumn === null || sortColumn === '') {
    return defaultColumn;
  }
  if (typeof sortColumn !== 'string') {
    throw new BadRequestException(
      `sortColumn must be one of the following values: ${allowed.join(', ')}`,
    );
  }
  const value = sortColumn.trim();
  if (!allowed.includes(value)) {
    throw new BadRequestException(
      `sortColumn must be one of the following values: ${allowed.join(', ')}`,
    );
  }
  return value;
}

export function resolveListSortOrder(
  sortOrder: unknown,
  defaultOrder: ListSortOrder = 'DESC',
): ListSortOrder {
  if (sortOrder === undefined || sortOrder === null || sortOrder === '') {
    return defaultOrder;
  }
  if (typeof sortOrder !== 'string') {
    throw new BadRequestException(
      `sortOrder must be one of the following values: ${LIST_SORT_ORDERS.join(', ')}`,
    );
  }
  const upper = sortOrder.trim().toUpperCase();
  if (upper !== 'ASC' && upper !== 'DESC') {
    throw new BadRequestException(
      `sortOrder must be one of the following values: ${LIST_SORT_ORDERS.join(', ')}`,
    );
  }
  return upper;
}
