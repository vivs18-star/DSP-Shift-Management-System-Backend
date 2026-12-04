import CryptoJS from 'crypto-js';
import { randomInt } from 'crypto';
import 'dotenv/config';

export const parseInt = (
  value: string | number | undefined | null,
): number | undefined => {
  if (value === undefined || value === null) return undefined;

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  const trimmed = value.toString().trim();
  if (trimmed === '') return undefined;

  const parsed = Number.parseInt(trimmed, 10);

  return Number.isNaN(parsed) ? undefined : parsed;
};

export const successResponse = <T>(
  data: T,
  defaultMessage: string = 'Success',
) => {
  // `{ ...array }` turns arrays into plain objects (`{0: first, ...}`), which
  // breaks clients that expect `data` to stay an array (e.g. file version list).
  const payload = (
    Array.isArray(data)
      ? [...data]
      : data !== null && typeof data === 'object'
        ? { ...(data as object) }
        : data
  ) as T;
  return {
    data: payload,
    message: defaultMessage,
  };
};

export const encrypt = (data: string) => {
  const secretKey = process.env.SECRET_KEY;
  if (!secretKey) throw new Error('Secret key is missing in env');
  const cipherText = encodeURIComponent(
    CryptoJS.AES.encrypt(data, secretKey).toString(),
  );
  return cipherText;
};

export const decrypt = (data: string) => {
  try {
    const secretKey = process.env.SECRET_KEY;
    if (!secretKey) throw new Error('Secret key is missing in env');
    const bytes = CryptoJS.AES.decrypt(
      decodeURIComponent(data),
      secretKey,
    ).toString(CryptoJS.enc.Utf8);
    return bytes;
  } catch {
    return null;
  }
};

export const combineName = ({
  names,
}: {
  names: (string | undefined | null)[];
}) => {
  if (!names.length) return '-';

  return names.filter((name) => name).join(' ') || '-';
};

import { CommonPaginationOptionType } from '@common/types';

export const paginationOption = (query: CommonPaginationOptionType) => {
  try {
    const {
      page = 1,
      limit = 10,
      search = '',
      sortColumn = '',
      sortOrder = '',
      all = false,
    } = query;

    const allFlag = all === true || all === 'true' || all === '1';

    const options = {
      page: Number(page),
      limit: Number(limit),
      search: String(search),
      sortColumn: String(sortColumn),
      sortOrder: String(sortOrder).toUpperCase(),
      all: allFlag,
    };
    return { ...query, options };
  } catch (error) {
    console.log(error);
    return query;
  }
};

export const generateRandomNumber = (length: number = 6): number => {
  const min = Math.pow(10, length - 1);
  const maxExclusive = Math.pow(10, length);
  return randomInt(min, maxExclusive);
};
